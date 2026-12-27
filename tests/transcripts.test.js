import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../server/local.ts";
import { authenticate, createUser } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { chat } from "../server/agent.ts";
import { setTestClock } from "../server/availability.ts";
setTestClock("2026-06-15T05:30:00Z"); // 11:00 IST
import { parseProfile } from "../server/model.ts";

async function makeSession(profileOverrides = {}) {
  const db = localDatabase(":memory:");
  const profile = parseProfile({
    city: "Hyderabad",
    diet: "nonveg",
    allergens: [],
    budget: 2000,
    ...profileOverrides,
  });
  const token = await createUser(db, profile);
  const id = await authenticate(db, token);
  const shop = new Shop(db, id);
  const cid = crypto.randomUUID();
  let viewId;
  const ask = async (text, autoOrder = true) => {
    const r = await chat(shop, text, undefined, {
      conversationId: cid,
      viewId,
      autoOrder,
    });
    if (r.viewId) viewId = r.viewId;
    return r;
  };
  return { db, shop, ask };
}

test("T01 budget, address, ETA, restaurant & profile questions", async (t) => {
  const { db, ask } = await makeSession({
    address: "Banjara Hills, Hyderabad",
    budget: 600,
  });
  t.after(() => db.close());

  const r1 = await ask("what was my remaining budget");
  assert.equal(r1.kind, "cart");
  assert.match(r1.text, /600/);

  await ask("add veg dum biryani");
  const r2 = await ask("what was my remaining budget");
  assert.equal(r2.kind, "cart");
  assert.match(r2.text, /left from ₹600/);

  const r3 = await ask("when will my order arrive");
  assert.equal(r3.kind, "cart");
  assert.match(r3.text, /minutes/);

  const r4 = await ask("show my profile");
  assert.equal(r4.kind, "profile");
  assert.doesNotMatch(r4.text, /Hyderabad,\s*Hyderabad/i);
});

test("T02 restaurant switch, price stats, comparison & strict fried rice", async (t) => {
  const { db, shop, ask } = await makeSession();
  t.after(() => db.close());

  await ask("i need a biryani with less budget");
  assert.equal((await shop.orders()).length, 0);

  const minR = await ask("what was the minimum amount of biryani price?");
  assert.match(minR.text, /₹228/);

  const other = await ask("i need from another restaurent");
  assert.equal((await shop.orders()).length, 0);
  assert.ok(other.options?.length > 0);

  const cmp = await ask("compare all the biryani from different restaurant");
  assert.match(cmp.text, /Lowest price:/);
  assert.match(cmp.text, /Fastest:/);

  const fr = await ask("Chicken fried Rice");
  assert.match(fr.text, /couldn’t find an exact/i);
});

test("T03 compound edit, typo confirm, dish+confirm, variant & qty fix", async (t) => {
  const { db, shop, ask } = await makeSession();
  t.after(() => db.close());

  await ask("add 2 mutton biryani");
  const comp = await ask(
    "hi remove one mutton biryani form my cart and add 2 chicken biryani to my cart",
  );
  assert.equal(comp.kind, "edit");
  assert.match(comp.text, /Removed 1 × Mutton Biryani/);
  assert.match(comp.text, /Chicken Biryani/i);

  const clr = await ask("clear my cart");
  assert.match(clr.text, /confirm clear cart/i);
  const done = await ask("cofirm");
  assert.equal(done.cart.total, 0);

  const ord1 = await ask("add 3 chicken biryani and confirm my order");
  assert.equal(ord1.kind, "order");
  assert.equal((await shop.orders()).length, 1);

  const addL = await ask("add 3 large chicken biryani");
  assert.equal(addL.kind, "edit");
  assert.match(addL.text, /Large/);

  const fixQ = await ask("i said 2 l");
  assert.equal(fixQ.kind, "edit");
  assert.match(fixQ.text, /Updated .* to 2/);
  assert.equal(fixQ.cart.items[0].quantity, 2);
});

test("T04 allergy refusal, missing dish honesty, capability & undo", async (t) => {
  const { db, shop, ask } = await makeSession({
    city: "Chennai",
    allergens: ["shellfish"],
    budget: 800,
  });
  t.after(() => db.close());

  const cap = await ask("What task you can do here?");
  assert.equal(cap.kind, "capability");
  assert.match(cap.text, /126/);

  const burg = await ask("you have burgger?");
  assert.equal(burg.options?.length ?? 0, 0);
  assert.doesNotMatch(burg.text, /Paris/i);

  const prawn = await ask("order prawn curry");
  assert.notEqual(prawn.kind, "order");
  assert.equal((await shop.orders()).length, 0);
});
