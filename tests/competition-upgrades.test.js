import test from "node:test";
import assert from "node:assert/strict";
import { localDatabase } from "../server/local.ts";
import { authenticate, createUser } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { chat } from "../server/agent.ts";
import { app } from "../server/http.ts";
import { parseProfile } from "../server/model.ts";
import { setTestClock } from "../server/availability.ts";
import { classifyWeather, clearWeatherCache, getCityWeather } from "../server/weather.ts";
import { recommendMenuItems } from "../server/recommender.ts";

setTestClock("2026-06-15T07:30:00Z"); // 13:00 IST lunch

test("M4: Default chat routes commerce/discovery calls through authenticated MCP session", async () => {
  const db = localDatabase(":memory:");
  try {
    const token = await createUser(
      db,
      parseProfile({ city: "Bengaluru", diet: "veg", budget: 500 }),
    );
    const id = await authenticate(db, token);
    const shop = new Shop(db, id);
    const cid = crypto.randomUUID();
    const s1 = await chat(shop, "show me biryani under 300", undefined, {
      conversationId: cid,
      autoOrder: false,
    });
    assert.ok(s1.trace.some((t) => t.name === "view_cart" && t.via === "mcp" && t.status === "success"));
    assert.ok(s1.trace.some((t) => t.name === "get_menu" && t.via === "mcp" && t.status === "success"));

    const s2 = await chat(shop, "add the first one", undefined, {
      conversationId: cid,
      viewId: s1.viewId,
      autoOrder: false,
    });
    assert.equal(s2.kind, "edit");
    assert.ok(s2.trace.some((t) => t.name === "update_cart" && t.via === "mcp" && t.status === "success"));
    // No confirmation ID or secrets in trace
    assert.ok(!JSON.stringify(s2.trace).includes("confirmation_id"));
  } finally {
    db.close();
  }
});

test("G1: /api/chat/stream emits live SSE trace events before done", async () => {
  const db = localDatabase(":memory:");
  try {
    const tokRes = await app.request(
      "/api/eval/token",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ city: "Hyderabad", diet: "veg", budget: 500 }),
      },
      { db, ip: "127.0.0.1" },
    );
    assert.equal(tokRes.status, 200);
    const { token } = await tokRes.json();

    const streamRes = await app.request(
      "/api/chat/stream",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `twiggy_session=${token}`,
        },
        body: JSON.stringify({ text: "show me dosa under 300" }),
      },
      { db, ip: "127.0.0.1" },
    );
    assert.equal(streamRes.status, 200);
    const body = await streamRes.text();
    assert.ok(body.includes("event: trace"), "expected live SSE trace event");
    assert.ok(body.includes("event: done"), "expected SSE done event");
    assert.ok(
      body.indexOf("event: trace") < body.indexOf("event: done"),
      "trace should arrive before done",
    );
  } finally {
    db.close();
  }
});

test("Weather: Open-Meteo classification, caching, graceful failure & non-overriding constraints", async () => {
  clearWeatherCache();
  assert.equal(classifyWeather(24, 61).condition, "rainy");
  assert.equal(classifyWeather(36, 0).condition, "hot");
  assert.equal(classifyWeather(14, 1).condition, "cold");
  assert.equal(classifyWeather(26, 2).condition, "mild");

  let calls = 0;
  const fakeOk = async () => {
    calls++;
    return new Response(
      JSON.stringify({ current: { temperature_2m: 23.4, weather_code: 63, time: "2026-06-15T13:00" } }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const w1 = await getCityWeather("Bengaluru", { fetchFn: fakeOk });
  const w2 = await getCityWeather("Bengaluru", { fetchFn: fakeOk });
  assert.equal(w1?.condition, "rainy");
  assert.equal(w2?.cached, true);
  assert.equal(calls, 1, "second call should hit cache");

  clearWeatherCache();
  const fakeFail = async () => {
    throw new Error("network down");
  };
  const wFail = await getCityWeather("Mumbai", { fetchFn: fakeFail });
  assert.equal(wFail, null, "must return null rather than fabricating weather");

  // Hard constraints still respected even when rainy weather boosts warm snacks
  const profile = parseProfile({ city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 200 });
  const rec = recommendMenuItems({
    profile,
    explicitDish: false,
    weather: w1,
    limit: 6,
  });
  for (const item of rec.items) {
    assert.equal(item.veg_type, "veg");
    assert.ok(item.price <= 200);
    assert.ok(!item.allergens.includes("peanut"));
  }
});
