import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../server/local.ts";
import { createUser, authenticate } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { parseProfile } from "../server/model.ts";
import { chat } from "../server/agent.ts";
import { AIOrchestrator } from "../server/ai-orchestrator.ts";
import { recommendMenuItems } from "../server/recommender.ts";
import { setTestClock } from "../server/availability.ts";
setTestClock("2026-06-15T05:30:00Z"); // 11:00 IST

async function setup(t, profile = {}) {
  const db = localDatabase();
  t.after(() => db.close());
  const shop = new Shop(
    db,
    await authenticate(
      db,
      await createUser(db, parseProfile({ budget: 1000, ...profile })),
    ),
  );
  return {
    shop,
    ask: (q, extra = {}) =>
      chat(shop, q, undefined, { orchestrator: new AIOrchestrator({ env: {} }), ...extra }),
  };
}

test("HQA-01: Negative exclusions exclude dish instead of searching for it", async (t) => {
  const { ask } = await setup(t, { city: "Hyderabad", diet: "veg" });
  const r1 = await ask("Not interested in biryani today.");
  assert.ok(
    (r1.options ?? []).every((d) => !/biryani/i.test(d.name)),
    "Excluded biryani must not appear in results",
  );
  const r2 = await ask("Biryani వద్దు, ఇంకేమైనా చెప్పు.");
  assert.ok(
    (r2.options ?? []).every((d) => !/biryani/i.test(d.name)),
    "Telugu 'Biryani వద్దు' must exclude biryani",
  );
});

test("HQA-02: Spice polarity negation (English & Telugu) sets max_spice, never min_spice", async (t) => {
  const { ask } = await setup(t, { city: "Hyderabad", diet: "veg" });
  const te = await ask("కొంచెం spicy తక్కువగా ఉండాలి.");
  assert.equal(te.filters?.min_spice, undefined, "Telugu 'less spicy' must NOT set min_spice");
  assert.ok((te.options ?? []).every((d) => d.spice_level <= 2));

  const fam = await setup(t, { city: "Hyderabad", diet: "nonveg", budget: 800 });
  const f = await fam.ask("We are four people. Two are vegetarian. One person doesn't like spicy food. Budget is 800 rupees.");
  assert.equal(f.filters?.min_spice, undefined, "'doesn't like spicy' must NOT set min_spice");
});

test("HQA-03: Leading filler 'Okay, add the second one' & Telugu ordinal add work", async (t) => {
  const { ask, shop } = await setup(t, { city: "Bengaluru", diet: "veg" });
  const list = await ask("Show me dosa");
  assert.ok(list.options.length >= 2);
  const r = await ask("Okay, add the second one.");
  assert.equal(r.kind, "edit");
  assert.equal((await shop.view()).items[0].id, list.options[1].id);

  // Telugu ordinal add
  const hyd = await setup(t, { city: "Hyderabad", diet: "veg" });
  const hList = await hyd.ask("show biryani");
  assert.ok(hList.options.length >= 2);
  const hAdd = await hyd.ask("రెండోది cart లో add చెయ్.");
  assert.equal(hAdd.kind, "edit");
  assert.equal((await hyd.shop.view()).items[0].id, hList.options[1].id);
});

test("HQA-04: Allergy safety response deduplicates repeated dish names", async (t) => {
  const { ask } = await setup(t, { city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
  const r = await ask("I have a severe peanut allergy. Can you 100% guarantee Rasmalai is safe with zero cross-contact?");
  const matches = r.text.match(/Rasmalai lists /g) ?? [];
  assert.equal(matches.length, 1, "Rasmalai allergy line must appear exactly once, not repeated per restaurant");
  assert.match(r.text, /cross-contact/i);
});

test("HQA-05: Dabeli classified as snack so lunch/dinner lead with main meals", () => {
  const ist13 = new Date(Date.UTC(2026, 5, 15, 13, 0, 0) - 5.5 * 3600_000);
  const rec = recommendMenuItems({
    profile: parseProfile({ city: "Bengaluru", diet: "veg", budget: 500 }),
    now: ist13,
    timeZone: "Asia/Kolkata",
    limit: 6,
  });
  assert.ok(rec.items.length > 0);
  assert.ok(
    !/dabeli|vada pav/i.test(rec.items[0].name),
    `Expected main meal first for lunch, got ${rec.items[0].name}`,
  );
});
