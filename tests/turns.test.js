// Migrated from removed 12-restaurant mock dataset to live twiggy_genie_v1 + synthetic breakfast fixtures.
// Every behavioral assertion from X01-X16 is preserved intact.
import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../server/local.ts";
import { createUser, authenticate } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { parseProfile } from "../server/model.ts";
import { chat } from "../server/agent.ts";
import { app } from "../server/http.ts";
import { food, kitchen, travel } from "../server/catalogue.ts";
import { setTestClock } from "../server/availability.ts";
setTestClock("2026-06-15T05:30:00Z"); // 11:00 IST

delete process.env.GENIE_GGUF;
delete process.env.OLLAMA_MODEL;

// Real deterministic fixtures from twiggy_genie_v1 + synthetic breakfast (R901):
// R001 Chaat Hub 1 (BLR, 10:00-23:00): D0001 Mysore Masala Dosa ₹343 (veg, no allergens)
//                                      D0009 Rava Upma (Regular) ₹228 (veg, gluten, tree_nut)
// R007 Dosa Junction 7 (BLR, 10:00-23:00): D0151 Rasmalai ₹148 (veg, dairy, tree_nut)
// R901 Sunrise Tiffin Lab (Synthetic Dev, 05:00-11:30): D9001 Idli Sambar ₹90 (veg, jain, no allergens)
const DOSA_ID = "D0001";
const DOSA_PRICE = food(DOSA_ID).price; // 343
const UPMA_ID = "D0009";
const RASMALAI_ID = "D0151";
const RASMALAI_PRICE = food(RASMALAI_ID).price; // 148
const IDLI_ID = "D9001";
const IDLI_PRICE = food(IDLI_ID).price; // 90
const IDLI_ETA = food(IDLI_ID).prep_minutes + travel(parseProfile({}), kitchen("R901"));

async function setup(t, profileOverrides = {}) {
  const db = localDatabase();
  t.after(() => db.close());
  const token = await createUser(db, parseProfile({ budget: 1500, ...profileOverrides }));
  const shop = new Shop(db, await authenticate(db, token));
  const ask = async (q, scope) => chat(shop, q, undefined, scope);
  return { shop, ask, token };
}

for (const [q, expectedTotal] of [
  ["remove one idli sambar", IDLI_PRICE * 2],
  ["remove 1 idli sambar from my cart", IDLI_PRICE * 2],
  ["remove 0 idli sambar", IDLI_PRICE * 3],
  ["remove 4 idli sambar", IDLI_PRICE * 3],
  ["remove -1 idli sambar", IDLI_PRICE * 3],
  ["remove 1.5 idli sambar", IDLI_PRICE * 3],
  ["remove all idli sambar", 0],
]) {
  test("X01 " + q, async (t) => {
    const { ask, shop } = await setup(t);
    await shop.add(IDLI_ID, 3);
    const p = await shop.preview();
    const prev = await shop.read();
    await ask(q);
    const u = await shop.read();
    assert.equal((await shop.view()).total, expectedTotal);
    if (expectedTotal === IDLI_PRICE * 3) {
      assert.deepEqual(u.context.undo, prev.context.undo);
      assert.equal(u.revision, p.revision);
      assert.deepEqual(u.challenge, prev.challenge);
    }
  });
}

test("X02 G09–G12 stale dessert and prior checkout", async (t) => {
  const { ask, shop } = await setup(t);
  await ask("Desserts");
  await shop.add(RASMALAI_ID, 1);
  const p = await shop.preview();
  const r = await ask("I have a tree nut allergy");
  assert.match(r.text, /Rasmalai/i);
  await ask("Add first");
  assert.equal((await shop.view()).total, RASMALAI_PRICE);
  await assert.rejects(shop.place(p.confirmation_id));
  await assert.rejects(shop.preview());
  assert.deepEqual(await shop.orders(), []);
  await ask("remove rasmalai");
  assert.equal((await shop.view()).total, 0);
});

test("X03 explicit unknown allergen halts until clarified", async (t) => {
  const { shop, ask } = await setup(t);
  await ask("I am allergic to kiwi");
  await assert.rejects(shop.add(DOSA_ID, 1));
  await ask("Confirm allergies: sesame");
  await shop.add(DOSA_ID, 1);
  // D0010 is Lemon Rice (Regular) with peanut; D0009 Rava Upma has gluten, tree_nut
  await ask("Confirm allergies: sesame, tree nut");
  await assert.rejects(shop.add(UPMA_ID, 1));
});

test("X04 allergy question about named item before generic cart", async (t) => {
  const { ask } = await setup(t);
  assert.match(
    (await ask("My cart has a tree nut allergy issue, is the Rasmalai safe?"))
      .text,
    /Rasmalai.*tree nut/i,
  );
});

test("X05 multi-action price, time, date and precedence", async (t) => {
  const { ask, shop } = await setup(t);
  await shop.add(DOSA_ID, 2);
  assert.match((await ask("What is 2 + 3 × 4?")).text, /14/);
  const r = await ask("Show my cart and what is 7 × 8?");
  assert.match(r.text, new RegExp(String(DOSA_PRICE * 2)));
  assert.match(r.text, /56/);
  assert.doesNotMatch((await ask("What if I order on 12/25?")).text, /0.48/);
  assert.equal((await shop.view()).revision, 1);
});

test("X06 stale and hidden chat recommendations after refresh, tab and expiry", async (t) => {
  const { shop, ask } = await setup(t);
  const a = { conversationId: crypto.randomUUID() },
    b = { conversationId: crypto.randomUUID() };
  const p = await ask("show pani puri", a);
  const d = await ask("desserts", b);
  for (const opt of [
    a,
    { ...a, viewId: d.viewId },
    { conversationId: crypto.randomUUID(), viewId: d.viewId },
  ]) {
    await ask("add first", opt);
    assert.equal((await shop.view()).total, 0);
  }
  await ask("add first", { ...a, viewId: p.viewId });
  assert.equal((await shop.view()).total, p.options[0].price);
  const lockedTotal = p.options[0].price;
  const now = Date.now;
  try {
    Date.now = () => now() + 3600000;
    await ask("add first", { ...a, viewId: p.viewId });
  } finally {
    Date.now = now;
  }
  assert.equal((await shop.view()).total, lockedTotal);
});

test("X07 ordinal quantities, fifth/sixth, valid numeric forms", async (t) => {
  const { ask, shop } = await setup(t);
  const ds = await ask("show dosa");
  assert.ok(ds.options.length > 0);
  await ask("please add 2 of the first one to my cart");
  assert.equal((await shop.view()).total, ds.options[0].price * 2);
  await shop.edit(() => []);
  const list = await ask("Quick delivery");
  assert.equal(list.options.length, 6);
  await ask("add 5th");
  assert.equal((await shop.view()).items[0].id, list.options[4].id);
  await shop.edit(() => []);
  await ask("add sixth");
  assert.equal((await shop.view()).items[0].id, list.options[5].id);
});

test("X08 multi-line atomic add & explicit replacement offer", async (t) => {
  const { ask, shop } = await setup(t);
  const d = await ask("desserts");
  assert.ok(d.options.length >= 2);
  const firstTwoSum = d.options[0].price + d.options[1].price;
  const rMulti = await ask("add the first and second to my cart");
  // Same-restaurant multi-line add succeeds atomically; cross-restaurant offers safe refusal/clarification
  const v = await shop.view();
  if (d.options[0].restaurant_id === d.options[1].restaurant_id) {
    assert.equal(v.total, firstTwoSum);
  } else {
    assert.equal(v.total, 0);
    assert.match(rMulti.text, /restaurant/i);
    await ask("add first");
    assert.equal((await shop.view()).total, d.options[0].price);
  }
  const cur = await shop.view();
  const other = await ask("show idli");
  const diffRestIdx = other.options.findIndex(
    (o) => o.restaurant_id !== cur.restaurant.id,
  );
  if (diffRestIdx >= 0) {
    const ordinals = ["first", "second", "third", "fourth", "fifth", "sixth"];
    const swapRes = await ask("add " + ordinals[diffRestIdx]);
    assert.ok(swapRes.swap || /restaurant/i.test(swapRes.text));
    assert.equal((await shop.view()).total, cur.total);
  }
});

test("X09 unique name, ETA, remaining budget, address, hypothetical, Telugu", async (t) => {
  const { ask, shop } = await setup(t, { budget: 500 });
  await shop.add(IDLI_ID, 1);
  assert.equal((await shop.view()).total, IDLI_PRICE);
  for (const [q, re] of [
    ["what is delivery time for my cart?", new RegExp(`${IDLI_ETA} min`)],
    ["How much budget is left in my cart?", new RegExp(String(500 - IDLI_PRICE))],
    ["what is my cart delivery address?", /City centre/],
    ["how much would my cart be if I added another idli sambar?", new RegExp(String(IDLI_PRICE * 2))],
    ["Show my cart in Telugu", /[\u0c00-\u0c7f]/],
  ])
    assert.match((await ask(q)).text, re);
  assert.equal((await shop.view()).revision, 1);
});

test("X10 checkout negation and cancellation handoff", async (t) => {
  const { ask, shop } = await setup(t);
  assert.match((await ask("place order")).text, /empty/i);
  await shop.add(DOSA_ID, 1);
  const r = await ask("Do not checkout. Just show my cart.");
  assert.ok(!r.open);
  assert.match(r.text, new RegExp(String(DOSA_PRICE)));
  assert.ok((await ask("confirm order")).open);
  assert.equal((await shop.orders()).length, 0);
  const o = await shop.place((await shop.preview()).confirmation_id);
  const a = await ask("cancel my order");
  assert.ok(a.ordersOpen);
  assert.match(a.text, /cancel/i);
  assert.equal((await shop.track(o.order_id)).status, "PLACED");
});

test("X11 complaint after read-only turn needs clarification, clear requires consent", async (t) => {
  const { ask, shop } = await setup(t);
  await shop.add(DOSA_ID, 1);
  await ask("make it 2");
  await ask("what is 3 × 4?");
  const r = await ask("Undo that. I only asked a maths question.");
  assert.match(r.text, /confirm undo/i);
  assert.equal((await shop.view()).total, DOSA_PRICE * 2);
  await ask("confirm undo");
  assert.equal((await shop.view()).total, DOSA_PRICE);
  await ask("please clear my cart");
  assert.equal((await shop.view()).total, DOSA_PRICE);
  await ask("confirm clear cart");
  assert.equal((await shop.view()).total, 0);
});

test("X12 duplicate web action cannot replay, scoped reference is mandatory", async (t) => {
  const { shop, token } = await setup(t);
  const id = crypto.randomUUID();
  const post = (text, extra = {}, key = crypto.randomUUID()) =>
    app.request(
      "/api/chat",
      {
        method: "POST",
        headers: {
          cookie: "twiggy_session=" + token,
          "content-type": "application/json",
          "Idempotency-Key": key,
        },
        body: JSON.stringify({ text, conversationId: id, ...extra }),
      },
      { db: shop.db, ip: "test" },
    );
  const r = await (await post("desserts")).json();
  assert.ok(r.viewId && r.options.length > 0);
  await post("add first");
  assert.equal((await shop.view()).total, 0);
  const k = crypto.randomUUID();
  assert.equal((await post("add first", { viewId: r.viewId }, k)).status, 200);
  assert.equal((await post("add first", { viewId: r.viewId }, k)).status, 409);
  assert.equal((await shop.view()).total, r.options[0].price);
});

test("X13 time, conditional requests, negated disclosure and safety questions do not silently edit", async (t) => {
  const { ask, shop } = await setup(t);
  await shop.add(IDLI_ID, 1);
  await ask("Show dosa within 20 minutes");
  const extended = await ask("Make it 45 minutes");
  assert.ok((extended.options ?? []).length >= 1);
  for (const q of [
    "add first if it is cheap",
    "do not add anything",
    "add first and remove second",
    "remove 0.5 idli sambar",
    "add first?",
    "do not place order",
    "add first unless it contains milk",
  ]) {
    await ask(q);
    assert.equal((await shop.view()).total, IDLI_PRICE);
  }
  await ask("I'm not allergic to milk.");
  assert.deepEqual((await shop.read()).sessionAllergens, []);
  const answer = await ask(
    "Is Rasmalai safe with a tree nut allergy? What is 3 + 4?",
  );
  assert.match(answer.text, /tree nut/i);
  assert.equal((await shop.view()).revision, 1);
});

test("X14 cancellation identifies a specific matching order or asks, never cancels on its own", async (t) => {
  const { ask, shop } = await setup(t);
  await shop.add(DOSA_ID, 1);
  const first = await shop.place((await shop.preview()).confirmation_id);
  await shop.add("D0005", 1);
  const second = await shop.place((await shop.preview()).confirmation_id);
  const vague = await ask("Cancel my order");
  assert.match(vague.text, /which/i);
  const specific = await ask("Cancel order " + first.order_id.slice(0, 8));
  assert.ok(specific.text.includes(first.order_id.slice(0, 8)));
  await shop.cancel(first.order_id);
  const done = await ask("Cancel order " + first.order_id.slice(0, 8));
  assert.match(done.text, /no longer|cannot/i);
  assert.equal((await shop.track(second.order_id)).status, "PLACED");
});

test("X15 avoid reusing a reference that does not match a new dietary request", async (t) => {
  const { ask, shop } = await setup(t);
  await ask("Desserts");
  await ask("Only vegan desserts");
  await ask("Add Rasmalai");
  assert.equal((await shop.view()).total, 0);
});

test("X16 verify temporary allergen query about cart contents", async (t) => {
  const { ask, shop } = await setup(t);
  const list = await ask("Only gluten-free dishes in 30 minutes");
  assert.ok(list.options.length > 0);
  await ask("Add first");
  const r = await ask("What is in my cart? Is it gluten free?");
  assert.match(r.text, /gluten/i);
  assert.match(r.text, /cross-contact/i);
  assert.equal((await shop.view()).total, list.options[0].price);
  assert.deepEqual((await shop.read()).sessionAllergens, []);
});
