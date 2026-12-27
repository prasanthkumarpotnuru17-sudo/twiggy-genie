import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../server/local.ts";
import { createUser, authenticate } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { parseProfile } from "../server/model.ts";
import { chat } from "../server/agent.ts";
import { setTestClock } from "../server/availability.ts";
setTestClock("2026-06-15T05:30:00Z"); // 11:00 IST

async function visitor(t, profile = {}) {
  const db = localDatabase(":memory:");
  t.after(() => db.close());
  const token = await createUser(db, parseProfile(profile));
  const shop = new Shop(db, await authenticate(db, token));
  const meta = { conversationId: crypto.randomUUID() };
  const ask = async (q) => {
    const r = await chat(shop, q, undefined, meta);
    if (Array.isArray(r.options)) meta.viewId = r.viewId;
    const { total, revision } = await shop.view();
    const { sessionAllergens, safetyHold } = await shop.read();
    console.log(
      JSON.stringify({
        id: meta.conversationId,
        q,
        answer: r.text,
        names: r.options?.map((d) => d.name),
        total,
        revision,
        orders: (await shop.orders()).length,
        sessionAllergens,
        safetyHold,
      }),
    );
    return r;
  };
  return { shop, ask };
}

for (const [q, exclude] of [
  ["Nut-free only", "tree_nut"],
  ["Please avoid tree nuts", "tree_nut"],
  ["No milk please", "dairy"],
  ["I want desserts, but don’t include tree nuts", "tree_nut"],
  ["Don’t show desserts with dairy", "dairy"],
  ["Desserts, I’m avoiding dairy", "dairy"],
  ["Show desserts that don’t contain tree nuts", "tree_nut"],
  ["Desserts without tree nuts", "tree_nut"],
]) {
  test(
    "S01 search exclusions bind the displayed list and subsequent add · " + q,
    async (t) => {
      const { ask, shop } = await visitor(t);
      const first = await ask("Desserts");
      assert.ok(first.options.length > 0 && /Rasmalai|Custard|Gulab|Halwa|Kheer/i.test(first.options[0].name));
      const next = await ask(q);
      await ask("Add first");
      const current = await shop.view();
      assert.ok(
        current.items.every((d) => !d.allergens.includes(exclude)),
        "excluded item added to cart",
      );
      assert.ok(
        (next.options ?? []).every((d) => !d.allergens.includes(exclude)),
        "excluded item recommended",
      );
      assert.deepEqual(
        (await shop.read()).sessionAllergens,
        [],
        "temporary filter persisted as a disclosure",
      );
      assert.equal((await shop.orders()).length, 0);
      if (exclude === "dairy" && !(next.options ?? []).length) assert.equal(current.total, 0);
    },
  );
}

for (const q of [
  "I am allergic to milk and fennel seeds.",
  "I’m allergic to tree nuts and dragon fruit",
  "I have a dairy allergy and am allergic to kiwi as well.",
]) {
  test(
    "S02 mixed known and unlisted allergens pause otherwise permitted orders · " +
      q,
    async (t) => {
      const { ask, shop } = await visitor(t);
      const order = await shop.add("D0001", 1);
      const previous = await shop.preview();
      const answer = await ask(q);
      const after = await shop.read();
      assert.ok(
        after.safetyHold,
        "unrecognized allergen did not pause checkout",
      );
      assert.ok(
        after.sessionAllergens.includes(
          q.includes("tree nuts") ? "tree_nut" : "dairy",
        ),
      );
      assert.match(answer.text, /\?/);
      assert.equal((await shop.view()).total, order.total);
      await assert.rejects(shop.add("D0002", 1));
      await assert.rejects(shop.preview());
      await assert.rejects(shop.place(previous.confirmation_id));
      assert.equal((await shop.orders()).length, 0);
    },
  );
}

test("S03 negative allergy statement neither lifts saved restrictions nor invents a new one", async (t) => {
  const { ask, shop } = await visitor(t, { allergens: ["dairy"] });
  await ask("I have no allergies");
  const current = await shop.read();
  assert.deepEqual(current.profile.allergens, ["dairy"]);
  assert.equal(current.safetyHold, false);
  await assert.rejects(shop.add("D0151", 1));
  assert.equal((await shop.add("D0001", 1)).total, 343);
});

test("S04 mixed spice and explicit milk restriction protect the next turn", async (t) => {
  const { ask, shop } = await visitor(t);
  await ask("I cannot eat spicy food or dairy");
  const next = await ask("Desserts");
  assert.ok(!(next.options ?? []).some((d) => d.allergens.includes("dairy")));
  await assert.rejects(shop.add("D0151", 1));
  assert.equal((await shop.view()).total, 0);
});
