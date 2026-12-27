import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../server/local.ts";
import { createUser, authenticate } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { parseProfile } from "../server/model.ts";
import {
  checkRestaurantAvailability,
  checkAvailability,
  setManuallyClosed,
  setOutOfStock,
  setTestClock,
} from "../server/availability.ts";
import { kitchen, food, findRestaurants } from "../server/catalogue.ts";
import { discover } from "../server/discovery.ts";
import { recommendMenuItems } from "../server/recommender.ts";
import { AIOrchestrator } from "../server/ai-orchestrator.ts";
import { buildAuthoritativeContext } from "../server/context-builder.ts";

// UTC Date corresponding to exact IST (UTC+05:30) wall time
const ist = (h, m = 0) => new Date(Date.UTC(2026, 5, 15, h, m, 0) - 5.5 * 3600_000);

const blrProfile = parseProfile({ city: "Bengaluru", diet: "veg", budget: 1000 });
const r901 = kitchen("R901"); // Synthetic breakfast 05:00-11:30 (BLR)
const r001 = kitchen("R001"); // Main restaurant 10:00-23:00 (BLR)
const r120 = kitchen("R120"); // Late-night restaurant 18:00-02:00 (Chennai)

test("AVAIL-01: All 12 IST boundary timestamps enforced consistently", (t) => {
  t.after(() => setTestClock(null));
  const boundaries = [
    [1, 59, false, false, true],   // 01:59 IST: 05:00-11:30 closed, 10:00-23:00 closed, 18:00-02:00 open
    [2, 0, false, false, true],    // 02:00 IST: inclusive end minute of 18:00-02:00
    [4, 59, false, false, false],  // 04:59 IST: all closed
    [5, 0, true, false, false],    // 05:00 IST: synthetic breakfast opens
    [9, 59, true, false, false],   // 09:59 IST: breakfast open, 10:00-23:00 closed
    [10, 0, true, true, false],    // 10:00 IST: both open
    [11, 29, true, true, false],   // 11:29 IST: both open
    [11, 30, true, true, false],   // 11:30 IST: inclusive end minute of 05:00-11:30
    [22, 59, false, true, true],   // 22:59 IST: 10:00-23:00 open, 18:00-02:00 open
    [23, 0, false, true, true],    // 23:00 IST: inclusive end minute of 10:00-23:00
    [23, 3, false, false, true],   // 23:03 IST (REM-01 exact reproduction!): BLR closed, Chennai late-night open!
    [0, 0, false, false, true],    // 00:00 IST: midnight crossover — 18:00-02:00 open
  ];
  for (const [h, m, exp901, exp001, exp120] of boundaries) {
    setTestClock(ist(h, m));
    const tag = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")} IST`;
    assert.equal(checkRestaurantAvailability(r901).available, exp901, `R901 at ${tag}`);
    assert.equal(checkRestaurantAvailability(r001).available, exp001, `R001 at ${tag}`);
    assert.equal(checkRestaurantAvailability(r120).available, exp120, `R120 at ${tag}`);
  }
});

test("AVAIL-02: REM-01 exact reproduction — at 23:03 IST discovery, recommender, cart add & checkout all agree BLR is closed", async (t) => {
  const db = localDatabase();
  t.after(() => {
    setTestClock(null);
    db.close();
  });
  setTestClock(ist(23, 3));
  const shop = new Shop(db, await authenticate(db, await createUser(db, blrProfile)));

  // 1. Catalogue search
  assert.equal(findRestaurants(blrProfile, {}).restaurants.length, 0);
  // 2. Discovery
  const disc = await discover(shop, "I'm hungry");
  assert.equal(disc.options.length, 0);
  assert.match(disc.text, /05:00/);
  // 3. Recommender
  const rec = recommendMenuItems({ profile: blrProfile });
  assert.equal(rec.items.length, 0);
  assert.match(rec.fallbackNote ?? "", /05:00/);
  // 4. Direct cart add (even with stale dish_id!) is BLOCKED
  await assert.rejects(() => shop.add("D9009", 1), /closed/i);
  await assert.rejects(() => shop.add("D0001", 1), /closed/i);
  assert.equal((await shop.view()).total, 0);
});

test("AVAIL-03: Restaurant closing AFTER cart add warns customer, preserves cart items, and blocks checkout", async (t) => {
  const db = localDatabase();
  t.after(() => {
    setTestClock(null);
    setManuallyClosed([]);
    setOutOfStock([]);
    db.close();
  });
  // Add at 10:30 IST while R001 is open
  setTestClock(ist(10, 30));
  const shop = new Shop(db, await authenticate(db, await createUser(db, blrProfile)));
  await shop.add("D0001", 1);
  assert.equal((await shop.view()).total, food("D0001").price);

  // Restaurant closes at 23:03 IST
  setTestClock(ist(23, 3));
  const v = await shop.view();
  assert.equal(v.items.length, 1, "Existing cart item must NOT be silently removed");
  assert.ok(v.warnings?.length > 0, "Customer must receive a clear closure warning");
  assert.match(v.warnings[0], /closed/i);
  await assert.rejects(() => shop.preview(), /closed/i);

  // Manual closure & dish out-of-stock enforcement
  setTestClock(ist(10, 30));
  setManuallyClosed(["R001"]);
  await assert.rejects(() => shop.preview(), /closed/i);
  setManuallyClosed([]);
  setOutOfStock(["D0001"]);
  const vStock = await shop.view();
  assert.equal(vStock.items.length, 1, "Out-of-stock item stays visible with warning");
  assert.match(vStock.warnings[0], /out of stock/i);
  await assert.rejects(() => shop.preview(), /out of stock/i);
  setOutOfStock([]);
  assert.equal((await shop.preview()).total, food("D0001").price);
});

test("AVAIL-04: Synthetic fixture disabling flag hides synthetic breakfast restaurants", (t) => {
  t.after(() => setTestClock(null));
  setTestClock(ist(8, 0));
  assert.equal(checkAvailability(r901, food("D9001"), { allowSynthetic: false }).code, "SYNTHETIC_DISABLED");
  assert.equal(checkAvailability(r901, food("D9001"), { allowSynthetic: true }).code, "OK");
});

test("REL-01: Two isolated sessions, simultaneous cart writes, and provider outage recovery", async (t) => {
  const db = localDatabase();
  t.after(() => {
    setTestClock(null);
    db.close();
  });
  setTestClock(ist(11, 0));
  const a = new Shop(db, await authenticate(db, await createUser(db, blrProfile)));
  const b = new Shop(db, await authenticate(db, await createUser(db, blrProfile)));

  // Simultaneous writes across independent sessions stay isolated
  await Promise.all([a.add("D9001", 2), b.add("D0001", 1)]);
  assert.equal((await a.view()).total, food("D9001").price * 2);
  assert.equal((await b.view()).total, food("D0001").price);

  // Provider outage recovery matrix: Gemini down -> Groq; Groq down -> Gemini; Both down -> deterministic
  const ctx = await buildAuthoritativeContext({ shop: a, text: "Suggest lunch", limit: 4 });
  const env = { GEMINI_API_KEY: "g-k", GROQ_API_KEY: "q-k" };

  const gemDown = new AIOrchestrator({
    env,
    fetchFn: async (u) =>
      String(u).includes("generativelanguage")
        ? new Response("down", { status: 503 })
        : new Response(JSON.stringify({ choices: [{ message: { content: "Groq handled lunch." } }] }), { status: 200, headers: { "content-type": "application/json" } }),
  });
  assert.ok((await gemDown.orchestrateResponse({ ctx })).providersUsed.includes("groq"));

  const groqDown = new AIOrchestrator({
    env,
    fetchFn: async (u) =>
      String(u).includes("api.groq.com")
        ? new Response("down", { status: 429 })
        : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Gemini handled lunch." }] } }] }), { status: 200, headers: { "content-type": "application/json" } }),
  });
  assert.ok((await groqDown.orchestrateResponse({ ctx })).providersUsed.includes("gemini"));

  const bothDown = new AIOrchestrator({
    env,
    fetchFn: async () => new Response("down", { status: 503 }),
  });
  const fb = await bothDown.orchestrateResponse({ ctx });
  assert.equal(fb.deterministicFallback, true);
  assert.ok(fb.text.length > 10);
});
