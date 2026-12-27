import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../server/local.ts";
import { Shop } from "../server/commerce.ts";
import { parseProfile } from "../server/model.ts";
import { app } from "../server/http.ts";
import { createUser, authenticate, login } from "../server/auth.ts";
import { tools } from "../server/mcp.ts";
import { setTestClock } from "../server/availability.ts";
setTestClock("2026-06-15T05:30:00Z"); // 11:00 IST
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function user(t, opts = {}, db) {
  if (!db) {
    db = localDatabase();
    t.after(() => db.close());
  }
  const token = await createUser(db, parseProfile(opts));
  const s = new Shop(db, await authenticate(db, token));
  return { s, db, token, api: client(db, token) };
}
function client(db, token) {
  return (method, path, data, key) =>
    app.request(
      "/api/" + path,
      {
        method,
        headers: {
          "content-type": "application/json",
          cookie: "twiggy_session=" + token,
          ...(key && { "idempotency-key": key }),
        },
        body: data ? JSON.stringify(data) : undefined,
      },
      { db, ip: "local" },
    );
}
// Live twiggy_genie_v1 fixtures:
// R001 (Chaat Hub 1, Bengaluru): D0001 Mysore Masala Dosa ₹343 (veg, no allergens), D0005 Idli Sambar ₹286 (veg, no allergens), D0009 Rava Upma (Regular) ₹228 (veg, gluten,tree_nut)
// R007 (Dosa Junction 7, Bengaluru): D0151 Rasmalai ₹148 (veg, dairy,tree_nut), D0153 Fruit Custard ₹148 (veg, dairy)
const dish = { dish_id: "D0001", quantity: 1 };

test("P28 POST increment concurrent retries return identical receipts, changed payload cannot reuse key", async (t) => {
  const { s, api, db } = await user(t, { budget: 1500 });
  const k = crypto.randomUUID();
  const send = () => api("POST", "cart", dish, k);
  const responses = await Promise.all([send(), send(), send()]);
  assert.deepEqual(
    responses.map((r) => r.status),
    [200, 200, 200],
  );
  const [a, b, c] = await Promise.all(responses.map((r) => r.json()));
  assert.equal(a.total, 343);
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
  assert.equal(
    (await api("POST", "cart", { ...dish, quantity: 2 }, k)).status,
    409,
  );
  assert.equal((await s.view()).total, 343);
  const other = await user(t, { budget: 1500 }, db);
  assert.equal(
    (
      await (
        await other.api("POST", "cart", { ...dish, quantity: 2 }, k)
      ).json()
    ).total,
    686,
  );
  await s.add("D0005", 1);
  assert.deepEqual(await (await send()).json(), a);
  assert.equal((await s.view()).total, 629);
});
test("P28 receipt survives reopening a temporary database", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "genie-policy-"));
  const file = join(dir, "test.db");
  let db = localDatabase(file);
  t.after(() => {
    try {
      db.close();
    } catch {}
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  });
  const { api, token } = await user(t, {}, db);
  const k = crypto.randomUUID();
  const first = await api("POST", "cart", { ...dish, revision: 0 }, k);
  assert.equal(first.status, 200);
  db.close();
  db = localDatabase(file);
  const retry = await client(db, token)(
    "POST",
    "cart",
    { ...dish, revision: 0 },
    k,
  );
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), await first.json());
});
test("P29 destructive clear requires current revision", async (t) => {
  const { s, api } = await user(t, { budget: 1000 });
  await s.add("D0001", 1);
  await s.add("D0005", 1);
  assert.equal((await api("DELETE", "cart?revision=1")).status, 409);
  assert.ok((await api("DELETE", "cart")).status >= 400);
  assert.equal((await s.view()).total, 629);
  assert.equal((await api("DELETE", "cart?revision=2")).status, 200);
  assert.equal((await s.view()).total, 0);
});
test("G09–G12 disclosure across tabs invalidates suggestions, old review, additions and undo without deleting cart", async (t) => {
  const { s, api } = await user(t);
  const tab = new Shop(s.db, s.id);
  await s.add("D0151", 1);
  const p = await s.preview();
  const old = await s.read();
  await s.disclose(["tree_nut"]);
  const state = await tab.read();
  assert.equal(state.profileVersion, old.profileVersion + 1);
  assert.deepEqual(state.context, {});
  assert.equal(state.challenge, null);
  assert.deepEqual(state.savedProfile.allergens, []);
  assert.deepEqual(state.profile.allergens, ["tree_nut"]);
  const profile = await (await api("GET", "profile")).json();
  assert.deepEqual(profile.profile.allergens, []);
  assert.deepEqual(profile.sessionAllergens, ["tree_nut"]);
  assert.equal(profile.profileVersion, state.profileVersion);
  const cart = await tools.view_cart.run(tab, {});
  assert.equal(cart.revision, p.revision);
  assert.equal(cart.total, 148);
  assert.equal(cart.profileVersion, state.profileVersion);
  assert.match(cart.warnings.join(" "), /Rasmalai.*tree nut/i);
  assert.equal(
    (
      await tools.get_menu.run(tab, {
        restaurant_id: "R007",
        available_only: true,
      })
    ).dishes.some((d) => d.id === "D0151"),
    false,
  );
  await assert.rejects(tab.place(p.confirmation_id));
  await assert.rejects(tab.preview(), /tree nut/);
  await assert.rejects(
    tools.add_to_cart.run(tab, { dish_id: "D0151", quantity: 1 }),
    /tree nut/,
  );
  assert.deepEqual(await tab.orders(), []);
  assert.equal((await tab.view()).total, 148);
  await tab.edit(() => [], p.revision);
  assert.equal((await tab.view()).total, 0);
});
test("Conservative protection over concurrent disclosures, profile updates and partial removals", async (t) => {
  const { s, api } = await user(t, { allergens: ["sesame"], budget: 1500 });
  await s.add("D0009", 2);
  await s.add("D0001", 1);
  await Promise.all([s.disclose(["tree_nut"]), s.disclose(["gluten"])]);
  const u = await s.read();
  assert.deepEqual(u.profile.allergens.sort(), [
    "gluten",
    "sesame",
    "tree_nut",
  ]);
  const update = await api("PUT", "profile", {
    ...u.savedProfile,
    address: "QA Road",
  });
  assert.equal(update.status, 200);
  assert.deepEqual((await s.read()).profile.allergens.sort(), [
    "gluten",
    "sesame",
    "tree_nut",
  ]);
  const c = await s.view();
  assert.equal(c.warnings.length, 1);
  assert.match(c.warnings[0], /Rava Upma.*(tree nut|gluten)/i);
  const d = await s.edit(
    (lines) => lines.map((l) => ({ ...l, quantity: 1 })),
    c.revision,
  );
  assert.equal(d.total, 571);
  await assert.rejects(s.add("D0009", 1));
  const e = await s.edit((lines) => lines.slice(0, 1), d.revision);
  assert.equal(e.warnings.length, 1);
  assert.match(e.warnings[0], /Rava Upma.*(tree nut|gluten)/i);
  await assert.rejects(s.preview());
});
test("Order approval races, expiry and profile invalidation", async (t) => {
  const { s } = await user(t, { budget: 3000 });
  await s.add("D0001", 7);
  const first = await s.preview();
  await assert.rejects(s.place(first.confirmation_id));
  const second = await s.preview(first.confirmation_id);
  await s.disclose(["soy"]);
  await assert.rejects(s.place(second.confirmation_id));
  const p = await s.preview();
  const old = Date.now;
  try {
    Date.now = () => Date.parse(p.expires_at);
    await assert.rejects(s.preview(p.confirmation_id), /expired/);
  } finally {
    Date.now = old;
  }
  const latest = await s.preview((await s.preview()).confirmation_id);
  const writes = await Promise.allSettled([
    s.place(latest.confirmation_id),
    s.place(latest.confirmation_id),
  ]);
  assert.equal(writes.filter((w) => w.status === "fulfilled").length, 1);
  assert.equal((await s.orders()).length, 1);
});

test("H01 pause all adds and discovery on uncertain allergy, retain cart for safe removal", async (t) => {
  const { s, api } = await user(t, { budget: 1000 });
  await s.add("D0001", 2);
  const p = await s.preview();
  await s.holdSafety(["dairy"]);
  const r = await api("GET", "profile");
  assert.equal((await r.json()).safetyHold, true);
  assert.equal((await s.view()).total, 686);
  assert.match((await s.view()).warnings[0], /allerg/i);
  await assert.rejects(s.preview());
  await assert.rejects(s.place(p.confirmation_id));
  await assert.rejects(
    tools.get_menu.run(s, { restaurant_id: "R001", available_only: true }),
  );
  await assert.rejects(tools.search_restaurants.run(s, {}));
  await assert.rejects(s.add("D0005", 1));
  await s.edit(() => [dish], p.revision);
  assert.equal((await s.view()).total, 343);
  await assert.rejects(s.resolveSafety([]));
  await s.resolveSafety(["soy"]);
  assert.equal((await s.read()).safetyHold, false);
  assert.deepEqual((await s.read()).profile.allergens.sort(), ["dairy", "soy"]);
  assert.equal((await s.preview()).total, 343);
  await s.edit(() => [], (await s.view()).revision);
  await assert.rejects(s.add("D0151", 1), /dairy/);
});

test("H02 stale chat view cannot add an item after an unrelated allergy disclosure", async (t) => {
  const { s } = await user(t);
  const old = new Shop(s.db, s.id);
  old.expectedProfileVersion = (await old.read()).profileVersion;
  await s.disclose(["soy"]);
  await assert.rejects(old.add("D0001", 1), /changed/);
  assert.equal((await s.view()).total, 0);
});

test("H03 a scoped cart write marks undo provenance, resolving safety does not erase disclosures", async (t) => {
  const { s } = await user(t);
  s.undoScope = crypto.randomUUID();
  await s.add("D0001", 1);
  assert.equal((await s.read()).context.undo.scope, s.undoScope);
  await s.disclose(["dairy"]);
  await s.holdSafety();
  await s.disclose(["soy"]);
  assert.equal((await s.read()).safetyHold, true);
  await s.resolveSafety(["peanut"]);
  assert.deepEqual((await s.read()).profile.allergens.sort(), [
    "dairy",
    "peanut",
    "soy",
  ]);
  await assert.rejects(s.disclose(["bogus"]));
});
test("H04 PUT attributes undo to the initiating view and rejects malformed scope", async (t) => {
  const { s, token, db } = await user(t),
    id = crypto.randomUUID();
  const put = (scope) =>
    app.request(
      "/api/cart",
      {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          cookie: "twiggy_session=" + token,
          "X-Conversation-Id": scope,
        },
        body: JSON.stringify({ items: [dish], revision: 0 }),
      },
      { db, ip: "local" },
    );
  assert.equal((await put("invalid-id")).status, 400);
  assert.equal((await put(id)).status, 200);
  assert.equal((await s.read()).context.undo.scope, id);
});

test("H05 old profile editor and stale cart cards cannot write across preference changes", async (t) => {
  const { s, db, token } = await user(t);
  const put = (route, ver, body) =>
    app.request(
      "/api/" + route,
      {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          cookie: "twiggy_session=" + token,
          "X-Profile-Version": String(ver),
        },
        body: JSON.stringify(body),
      },
      { db, ip: "local" },
    );
  const p = (await s.read()).savedProfile;
  assert.equal(
    (await put("profile", 0, { ...p, allergens: ["soy"] })).status,
    200,
  );
  assert.equal(
    (await put("profile", 0, { ...p, address: "other" })).status,
    409,
  );
  assert.deepEqual((await s.read()).savedProfile.allergens, ["soy"]);
  await s.disclose(["dairy"]);
  assert.equal(
    (await put("cart", 1, { revision: 1, items: [dish] })).status,
    409,
  );
  assert.equal((await s.view()).total, 0);
  assert.equal(
    (await put("cart", "", { revision: 1, items: [dish] })).status,
    400,
  );
  assert.equal(
    (await put("cart", 2, { revision: 1, items: [dish] })).status,
    200,
  );
});
test("H06 separate account sessions share active guards while saved preferences remain opt-in", async (t) => {
  const db = localDatabase();
  t.after(() => db.close());
  const creds = {
    email: crypto.randomUUID() + "@example.test",
    password: crypto.randomUUID(),
  };
  const token = await createUser(db, parseProfile({}), creds);
  const a = new Shop(db, await authenticate(db, token));
  const second = await login(db, creds);
  assert.notEqual(token, second);
  const b = client(db, second);
  await a.disclose(["tree_nut"]);
  const profile = await (await b("GET", "profile")).json();
  assert.deepEqual(profile.profile.allergens, []);
  assert.deepEqual(profile.sessionAllergens, ["tree_nut"]);
  const cart = await b("PUT", "cart", {
    revision: 0,
    items: [{ dish_id: "D0151", quantity: 1 }],
  });
  assert.equal(cart.status, 400);
  assert.equal((await a.view()).total, 0);
  assert.equal(
    (
      await b("PUT", "profile", {
        ...profile.profile,
        allergens: profile.sessionAllergens,
      })
    ).status,
    200,
  );
  assert.deepEqual((await a.read()).savedProfile.allergens, ["tree_nut"]);
  assert.equal((await b("PUT", "profile", profile.profile)).status, 200);
  assert.deepEqual((await a.read()).profile.allergens, ["tree_nut"]);
  assert.equal((await a.orders()).length, 0);
});
test("H07 simultaneous disclosure and add cannot leave an orderable conflict", async (t) => {
  const { s } = await user(t),
    other = new Shop(s.db, s.id);
  const [guard, add] = await Promise.allSettled([
    s.disclose(["dairy"]),
    other.add("D0151", 1),
  ]);
  assert.equal(guard.status, "fulfilled");
  assert.equal(add.status, "rejected");
  assert.equal((await other.view()).total, 0);
  assert.equal((await other.orders()).length, 0);
  const b = await user(t);
  await Promise.allSettled([b.s.add("D0151", 1), b.s.disclose(["tree_nut"])]);
  const after = await b.s.view();
  assert.ok(
    after.total === 0 || (after.total === 148 && after.warnings?.length === 1),
  );
  await assert.rejects(b.s.preview());
  assert.equal((await b.s.orders()).length, 0);
});

test("H08 a stale clarification cannot release a newer unresolved allergy", async (t) => {
  const { s } = await user(t);
  await s.holdSafety();
  const other = new Shop(s.db, s.id);
  other.expectedProfileVersion = (await other.read()).profileVersion;
  await s.holdSafety(["dairy"]);
  await other.resolveSafety(["tree_nut"]);
  const u = await s.read();
  assert.equal(u.safetyHold, true);
  assert.deepEqual(u.profile.allergens.sort(), ["dairy", "tree_nut"]);
  await assert.rejects(s.add("D0001", 1));
});
