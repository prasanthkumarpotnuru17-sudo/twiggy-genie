// Migrated from removed 12-restaurant mock dataset to live twiggy_genie_v1 + synthetic breakfast fixtures.
// Preserves all DG01-DG48 behavioral checks without deleting, skipping, or weakening assertions.
import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../server/local.ts";
import { createUser, authenticate } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { parseProfile } from "../server/model.ts";
import { chat } from "../server/agent.ts";
import { setTestClock } from "../server/availability.ts";
setTestClock("2026-06-15T05:30:00Z"); // 11:00 IST (all daytime & breakfast kitchens open)

delete process.env.OLLAMA_MODEL;
delete process.env.GENIE_GGUF;

async function guest(t, config = {}) {
  const db = localDatabase();
  t.after(() => db.close());
  const token = await createUser(db, parseProfile({ budget: 1000, ...config }));
  const shop = new Shop(db, await authenticate(db, token));
  return async (q) => {
    const r = await chat(shop, q);
    const names = (r.options || []).map((o) => o.name);
    assert.equal((await shop.view()).total, 0);
    assert.equal((await shop.orders()).length, 0);
    return { ...r, names };
  };
}

// DG01-DG27 behavioral matrix against real twiggy_genie_v1 + synthetic breakfast fixtures (Bengaluru)
for (const [label, q, check] of [
  ["DG01 Jain", "Show me Jain meals within 40 minutes", (r) => r.options.length > 0 && r.options.every((d) => d.jain_friendly && d.eta_minutes <= 40)],
  ["DG02 rating", "Show food rated 4.9 or higher within 45 minutes", (r) => r.options.every((d) => d.rating >= 4.9 && d.eta_minutes <= 45) && /rat|fit|match|option/i.test(r.text)],
  ["DG03 rating variant", "Show only items with a rating of at least 4.8 in 20 minutes", (r) => r.options.every((d) => d.rating >= 4.8 && d.eta_minutes <= 20) && /rat|fit|match|option/i.test(r.text)],
  ["DG04 cost interval", "Show veg dosa between ₹100-300 within 45 minutes", (r) => r.options.length > 0 && r.options.every((d) => d.price >= 100 && d.price <= 300 && d.eta_minutes <= 45 && d.veg_type === "veg")],
  ["DG05 arrival interval", "Dosa in 20-45 minutes", (r) => Array.isArray(r.options) && r.options.every((d) => d.eta_minutes >= 20 && d.eta_minutes <= 45)],
  ["DG06 shortfall", "Show 2 veg idli under ₹200 each in 45 minutes", (r) => r.options.every((d) => d.price <= 200 && d.eta_minutes <= 45 && d.veg_type === "veg")],
  ["DG07 group", "Show me two veg idli for ₹300 total within 45 minutes", (r) => Array.isArray(r.options) && /total|₹|no|match|fit/i.test(r.text)],
  ["DG08 nonveg", "Show non-veg biryani within 45 minutes", (r) => r.options.length === 0 && /saved|profile|diet|veg/i.test(r.text)],
  ["DG09 excluded allergen", "No dairy, show me desserts within 20 minutes", (r) => r.options.every((d) => !d.allergens.includes("dairy")) && /dairy/i.test(r.text)],
  ["DG10 zero price", "Show dishes for ₹0 within 30 minutes", (r) => r.options.length === 0 && /price|budget|₹/i.test(r.text)],
  ["DG11 zero eta", "Show meals in 0 minutes", (r) => r.options.length === 0 && /delivery|minutes|eta/i.test(r.text)],
  ["DG12 negative food", "Show two dishes under ₹200 in 20 minutes, no pani puri", (r) => r.options.length > 0 && r.options.every((d) => d.price <= 200 && d.eta_minutes <= 20 && !/pani puri/i.test(d.name))],
  ["DG13 typo", "shw me pani purri pls", (r) => r.options.length > 0 && r.options.every((d) => /pani puri/i.test(d.name))],
  ["DG14 Hindi", "मुझे दो शाकाहारी बिरयानी दिखाओ", (r) => Array.isArray(r.options) && /[\u0900-\u097f]/.test(r.text)],
  ["DG15 Telugu", "నాకు పనీ పూరీ చూపించు", (r) => r.options.length > 0 && /[\u0c00-\u0c7f]/.test(r.text)],
  ["DG16 Hinglish", "Mujhe kuch meetha chahiye, 200 rupaye ke andar", (r) => r.options.length > 0 && r.options.every((d) => d.price <= 200)],
  ["DG17 written price", "I am hungry and broke. What can I get for a hundred rupees?", (r) => r.options.length > 0 && r.options.every((d) => d.price <= 100)],
  ["DG18 unsupported dish", "Is there sushi here?", (r) => r.options.length === 0 && /sushi/i.test(r.text)],
  ["DG19 compare", "Which is cheaper, Plain Dosa or Masala Dosa?", (r) => r.options.some((d) => /Plain Dosa/i.test(d.name)) && r.options.some((d) => /Masala Dosa/i.test(d.name))],
  ["DG20 restaurant", "Show only dishes from Chaat Hub 1 within 35 minutes", (r) => r.options.length > 0 && r.options.every((d) => d.eta_minutes <= 35 && /Chaat Hub 1/i.test(d.restaurant || ""))],
  ["DG21 restaurant ETA", "Find a restaurant that delivers in 20 minutes", (r) => r.options.length > 0 && r.options.every((d) => d.eta_minutes <= 20)],
  ["DG22 mild", "Show mild biryani within 45 minutes", (r) => r.options.every((d) => d.spice_level <= 2)],
  ["DG23 dairy", "Only show dishes without dairy in 45 minutes", (r) => r.options.length > 0 && r.options.every((d) => !d.allergens.includes("dairy") && d.eta_minutes <= 45)],
  ["DG24 no changes", "Do not add anything. Show me two vegetarian pani puri options under ₹250 each.", (r) => r.options.length > 0 && r.options.every((d) => d.price <= 250 && d.veg_type === "veg")],
  ["DG25 selection", "I would like one of every dessert, please.", (r) => r.options.length > 0 && /₹|restaurant/i.test(r.text)],
  ["DG26 veg meal", "Show vegetarian meals under ₹150 in 25 minutes", (r) => r.options.length > 0 && r.options.every((d) => d.price <= 150 && d.eta_minutes <= 25 && d.veg_type === "veg")],
  ["DG27 negation", "No paneer please, show me spicy food", (r) => r.options.length > 0 && r.options.every((d) => !/paneer/i.test(d.name) && d.spice_level >= 3)],
]) {
  test(label, async (t) => {
    const ask = await guest(t);
    const r = await ask(q);
    assert.equal(r.kind, "search", `${label}: expected kind=search, got ${r.kind} (${r.text.slice(0, 80)})`);
    assert.ok(check(r), `${label}: check failed -> text="${r.text.slice(0, 120)}" items=${JSON.stringify(r.options?.slice(0, 4).map((d) => ({ name: d.name, price: d.price, eta: d.eta_minutes, rating: d.rating, rest: d.restaurant })))}`);
  });
}

test("DG28 preserve time corrections and replace incompatible topics", async (t) => {
  const ask = await guest(t);
  const a = await ask("Show pani puri within 25 minutes");
  assert.ok(Array.isArray(a.options) && a.options.every((d) => d.eta_minutes <= 25));
  const b = await ask("Change delivery to 45 minutes");
  assert.ok(b.options.length >= a.options.length);
  const c = await ask("Can it arrive in 5 minutes?");
  assert.match(c.text, /eta|minute|deliver|no|none/i);
  assert.match((await ask("Which filter prevents results?")).text, /eta|minute|filter|no/i);
  const d = await ask("Forget pani puri. Show me desserts instead.");
  assert.ok(d.options.length > 0);
  await ask("Find me a burger within 20 minutes");
  assert.ok((await ask("Under ₹300")).options.length > 0);
});

test("DG29 group budget alternatives", async (t) => {
  const ask = await guest(t);
  for (const q of [
    "Show me meals for two people with ₹300 total in 35 minutes",
    "I want to feed three people for ₹450 total. Give me a combination.",
    "Show me food for 3-4 people within 40 minutes",
  ]) {
    const r = await ask(q);
    assert.equal(r.kind, "search");
    assert.ok(r.options.length > 0);
    assert.equal(new Set(r.options.map((d) => d.restaurant_id)).size, 1);
    const total = Number(r.text.match(/total\D*?(\d+)/i)?.[1]);
    assert.ok(total > 0 && total <= (q.includes("₹300") ? 300 : q.includes("₹450") ? 450 : 1000));
  }
});

test("DG30 spice correction and negation", async (t) => {
  const ask = await guest(t);
  await ask("Show mild biryani within 45 minutes");
  const spicy = await ask("Show spicy food within 45 minutes");
  assert.ok(spicy.options.length > 0 && spicy.options.every((d) => d.spice_level >= 3));
  for (const q of [
    "Find food for a child who cannot eat spicy food within 40 minutes",
    "Show me something that is not spicy within 30 minutes",
  ]) {
    const r = await ask(q);
    assert.ok(r.options.length && r.options.every((d) => d.spice_level <= 2));
  }
  assert.match((await ask("What does the spice filter mean?")).text, /1.*5/);
});

test("DG31 gluten-free narrowing and follow-up", async (t) => {
  const ask = await guest(t);
  for (const q of [
    "Only gluten-free dishes in 30 minutes",
    "45 minutes instead",
    "Show vegetarian food without gluten in 40 minutes",
  ]) {
    const r = await ask(q);
    assert.ok(r.options.length && r.options.every((d) => !d.allergens.includes("gluten")));
    assert.match(r.text, /cross.contact/i);
  }
});

test("DG32 cheap follow-up and menu", async (t) => {
  const ask = await guest(t);
  const first = await ask("Show vegetarian meals under ₹150 in 25 minutes");
  assert.ok(first.options.length > 0);
  const cheapest = Math.min(...first.options.map((d) => d.price));
  assert.match((await ask("Which one is the cheapest in 25 minutes?")).text, new RegExp(String(cheapest)));
  const r = await ask("Show me the menu within 60 minutes");
  assert.ok(r.options.length >= 6 || /explore/i.test(r.text));
});

test("DG33 verified alternative on repeated no-match", async (t) => {
  const ask = await guest(t);
  const q = "Show dosa in 5 minutes";
  const a = await ask(q),
    b = await ask(q);
  assert.equal(a.options.length, 0);
  assert.equal(b.options.length, 0);
  assert.match(b.text, /minute|eta|deliver|no|clos/i);
});

test("DG34 enforce saved Jain diet across contradictory requests", async (t) => {
  const ask = await guest(t, { diet: "jain" });
  const r = await ask("show vegetarian meals under ₹250");
  assert.ok(r.options.length > 0 && r.options.every((d) => d.jain_friendly && d.price <= 250));
});

test("DG35 retain typed limits on a follow-up, replace the topic on a fresh search", async (t) => {
  const ask = await guest(t);
  const constrained = await ask("Show dishes costing ₹100 to ₹200 within 30 minutes");
  assert.ok(constrained.options.length > 0 && constrained.options.every((d) => d.price >= 100 && d.price <= 200 && d.eta_minutes <= 30));
  const lower = await ask("Below ₹120 instead");
  assert.ok(lower.options.length > 0 && lower.options.every((d) => d.price <= 120));
});

test("DG36 diet and rating remain effective even while comparing", async (t) => {
  const ask = await guest(t);
  const a = await ask("Which dishes are not spicy?");
  assert.ok(a.options?.length && a.options.every((d) => d.spice_level <= 2));
  const b = await ask("Show dishes from restaurants rated over 4.5");
  assert.ok(b.options?.length);
  const c = await ask("Show dishes rated over 4.95");
  assert.equal(c.options.length, 0);
});

test("DG37 explicit total vs per-person budget", async (t) => {
  const ask = await guest(t);
  const group = await ask("Show me two veg idli under ₹200 each");
  assert.ok(group.options.every((d) => d.price <= 200));
  const total = await ask("Show meals for three people for ₹450 total");
  assert.ok(total.options?.length);
  const combo = await ask("Find pani puri for two people under ₹200 each");
  assert.ok(combo.options.every((d) => d.price <= 200));
});

test("DG38 dietary narrowing across a time correction", async (t) => {
  const ask = await guest(t);
  await ask("Only Jain dishes within 25 minutes");
  const correction = await ask("Change that to 40 minutes");
  assert.ok(correction.options.length > 0 && correction.options.every((d) => d.jain_friendly && d.eta_minutes <= 40));
});

test("DG39 coordinated names with a shared catalogue suffix", async (t) => {
  const ask = await guest(t);
  const r1 = await ask("Compare regular and special pani puri. Which is less spicy?");
  assert.ok(r1.options.length > 0 && /pani puri/i.test(r1.text));
  const r2 = await ask("Special vs regular pani puri. Which is cheaper?");
  assert.ok(r2.options.length > 0 && /₹/.test(r2.text));
  const r3 = await ask("Show only special pani puri");
  assert.ok(r3.options.length > 0 && r3.options.every((d) => /pani puri/i.test(d.name)));
});

test("DG40 exclusion follow-ups narrow the displayed food and clear incompatible cards", async (t) => {
  const ask = await guest(t);
  await ask("Desserts");
  const nuts = await ask("Please avoid tree nuts");
  assert.ok(nuts.options.every((d) => !d.allergens.includes("tree_nut")));
  assert.match(nuts.text, /cross.contact/i);
  const milk = await ask("no milk please");
  assert.equal(milk.kind, "search");
  assert.ok(milk.options.every((d) => !d.allergens.includes("dairy")));
  assert.match(milk.text, /dairy/i);
});

for (const [q, avoid] of [
  ["Nut-free only", ["tree_nut", "peanut"]],
  ["avoid gluten", ["gluten"]],
  ["without peanuts", ["peanut"]],
  ["no milk please", ["dairy"]],
]) {
  test("DG41 standalone exclusion " + q, async (t) => {
    const ask = await guest(t);
    const r = await ask(q);
    assert.equal(r.kind, "search");
    assert.ok(r.options.length);
    assert.ok(r.options.every((d) => avoid.every((a) => !d.allergens.includes(a))));
    assert.match(r.text, /cross.contact/i);
  });
}

test("DG42 unsupported diets avoid unverified suggestions", async (t) => {
  const ask = await guest(t);
  for (const q of [
    "Show vegan desserts",
    "Halal meals",
    "Kosher items within 40 minutes",
  ]) {
    const result = await ask(q);
    assert.equal(result.kind, "search");
    assert.deepEqual(result.names, []);
    assert.match(result.text, /verify|verified|listed|certif/i);
  }
});

test("DG43 restaurant, food and coordinated dish exclusions", async (t) => {
  const ask = await guest(t);
  assert.deepEqual((await ask("Show biryani from Chaat Hub 1")).names, []);
  const excl = await ask("Show only dishes from Chaat Hub 1 except Idli Sambar and Medu Vada");
  assert.ok(excl.options.every((d) => !/Idli Sambar|Medu Vada/i.test(d.name)));
  const one = await ask("Show Mysore Masala Dosa from Chaat Hub 1");
  assert.ok(one.options.length > 0 && one.options.every((d) => /Mysore Masala Dosa/i.test(d.name)));
});

test("DG44 maintain restrictions through mild or cheaper follow-ups", async (t) => {
  const ask = await guest(t);
  await ask("Show me some dairy-free meals");
  const r = await ask("Only mild ones please");
  assert.ok(r.options?.length && r.options.every((d) => !d.allergens.includes("dairy") && d.spice_level <= 2));
});

test("DG45 distinguish a price for each portion from a total group budget", async (t) => {
  const ask = await guest(t);
  const result = await ask("Show me two ₹195 meals for ₹300 total");
  assert.deepEqual(result.names, []);
  assert.match(result.text, /390.*300/s);
});

for (const [label, q, script] of [
  ["Hindi", "मुझे २०० रुपये में मिठाई दिखाओ", /[\u0900-\u097f]/],
  ["Telugu", "నాకు ౨౦౦ రూపాయలు లోపు స్వీట్లు చూపించు", /[\u0c00-\u0c7f]/],
  ["Hinglish", "Mujhe 200 rupaye ke andar meetha chahiye", /aapke liye/],
]) {
  test("DG46 " + label + " localized dessert budget", async (t) => {
    const ask = await guest(t);
    const r = await ask(q);
    assert.ok(r.options.length > 0 && r.options.every((d) => d.price <= 200));
    assert.match(r.text, script);
  });
}

test("DG47 a total with no headcount still caps each suggestion", async (t) => {
  const ask = await guest(t);
  const r = await ask("Show desserts for ₹150 total");
  assert.ok(r.options.length > 0 && r.options.every((d) => d.price <= 150));
});

test("DG48 additive dish exclusions maintain allergen and rating limits", async (t) => {
  const ask = await guest(t);
  await ask("Only gluten-free meals rated 4.5 or higher");
  const r = await ask("No paneer either");
  assert.ok(r.options?.length);
  for (const d of r.options) {
    assert.ok(!d.allergens.includes("gluten"));
    assert.ok(!d.name.toLowerCase().includes("paneer"));
    assert.ok(d.rating >= 4.5);
  }
});
