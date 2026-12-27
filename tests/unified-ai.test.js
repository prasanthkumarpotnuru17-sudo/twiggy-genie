import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { app } from "../server/http.ts";
import { localDatabase } from "../server/local.ts";
import { authenticate, createUser } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { chat } from "../server/agent.ts";
import {
  getCurrentMealContext,
  isOpenDuringHours,
} from "../server/meal-time.ts";
import { recommendMenuItems, setOutOfStock } from "../server/recommender.ts";
import { setTestClock } from "../server/availability.ts";
import { buildAuthoritativeContext } from "../server/context-builder.ts";
import { AIOrchestrator } from "../server/ai-orchestrator.ts";
import { dishes, restaurants } from "../server/catalogue.ts";

function makeTempEnv() {
  const dir = mkdtempSync(join(tmpdir(), "twiggy-unified-"));
  const dbPath = join(dir, "test.sqlite");
  const db = localDatabase(dbPath);
  const cleanup = () => {
    try {
      db.db?.close?.();
    } catch {}
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {}
  };
  return { db, cleanup };
}

// Helper: build UTC Date corresponding to a given IST (UTC+05:30) wall time.
function istDate(year, month, day, hour, minute = 0) {
  const utcMs =
    Date.UTC(year, month - 1, day, hour, minute, 0) - (5 * 60 + 30) * 60_000;
  return new Date(utcMs);
}

const baseProfile = {
  city: "Bengaluru",
  address: "Indiranagar, Bengaluru",
  diet: "veg",
  allergens: [],
  budget: 500,
};

test("S01-S04 & S20: Meal-period boundaries, midnight transition, and time-aware recommendations", () => {
  const cases = [
    [4, 59, "late_night"],
    [5, 0, "breakfast"],
    [8, 0, "breakfast"],
    [10, 59, "breakfast"],
    [11, 0, "lunch"],
    [13, 0, "lunch"],
    [15, 29, "lunch"],
    [15, 30, "evening_snacks"],
    [17, 0, "evening_snacks"],
    [18, 29, "evening_snacks"],
    [18, 30, "dinner"],
    [20, 0, "dinner"],
    [22, 59, "dinner"],
    [23, 0, "late_night"],
    [23, 59, "late_night"],
    [0, 0, "late_night"],
  ];
  for (const [h, m, expected] of cases) {
    const ctx = getCurrentMealContext(istDate(2026, 6, 15, h, m), "Asia/Kolkata");
    assert.equal(ctx.mealPeriod, expected, `Expected ${expected} at ${h}:${m} IST, got ${ctx.mealPeriod}`);
  }

  // Invalid timezone falls back safely to Asia/Kolkata
  const badTz = getCurrentMealContext(istDate(2026, 6, 15, 8, 0), "Not/A_Zone");
  assert.equal(badTz.timeZone, "Asia/Kolkata");
  assert.equal(badTz.mealPeriod, "breakfast");

  // 8 AM IST: synthetic breakfast kitchens (05:00-11:30) serve breakfast items!
  const r8 = recommendMenuItems({
    profile: baseProfile,
    now: istDate(2026, 6, 15, 8, 0),
    timeZone: "Asia/Kolkata",
    limit: 6,
  });
  assert.equal(r8.mealContext.mealPeriod, "breakfast");
  assert.ok(r8.items.length > 0, "Expected synthetic 05:00-11:30 breakfast items at 08:00 IST");
  assert.ok(
    r8.items.every((d) => d.suitable_meal_periods.includes("breakfast")),
    "8 AM generic picks must prioritize breakfast meal period items",
  );
  assert.ok(
    r8.items.every((d) => d.service_hours === "05:00-11:30"),
    "Restaurants opening at 10:00 must not be shown open at 08:00",
  );

  // 3 AM IST: all Bengaluru restaurants are closed; reports next opening time 05:00
  const r3 = recommendMenuItems({
    profile: baseProfile,
    now: istDate(2026, 6, 15, 3, 0),
    timeZone: "Asia/Kolkata",
    limit: 6,
  });
  assert.equal(r3.items.length, 0, "All Bengaluru restaurants should be closed at 03:00 IST");
  assert.match(r3.fallbackNote ?? "", /05:00/);

  // 1 PM prioritizes lunch items (not breakfast idli/dosa)
  const r13 = recommendMenuItems({
    profile: baseProfile,
    now: istDate(2026, 6, 15, 13, 0),
    timeZone: "Asia/Kolkata",
    limit: 6,
  });
  assert.equal(r13.mealContext.mealPeriod, "lunch");
  assert.ok(r13.items.length > 0);
  assert.ok(
    r13.items.every((d) => d.suitable_meal_periods.includes("lunch")),
    "1 PM generic picks must match lunch meal period",
  );

  // 5 PM prioritizes evening snacks / beverages
  const r17 = recommendMenuItems({
    profile: baseProfile,
    now: istDate(2026, 6, 15, 17, 0),
    timeZone: "Asia/Kolkata",
    limit: 6,
  });
  assert.equal(r17.mealContext.mealPeriod, "evening_snacks");
  assert.ok(r17.items.length > 0);
  assert.ok(
    r17.items.every((d) => d.suitable_meal_periods.includes("evening_snacks")),
    "5 PM generic picks must match evening snacks meal period",
  );

  // 8 PM prioritizes dinner items
  const r20 = recommendMenuItems({
    profile: baseProfile,
    now: istDate(2026, 6, 15, 20, 0),
    timeZone: "Asia/Kolkata",
    limit: 6,
  });
  assert.equal(r20.mealContext.mealPeriod, "dinner");
  assert.ok(r20.items.length > 0);
  assert.ok(
    r20.items.every((d) => d.suitable_meal_periods.includes("dinner")),
    "8 PM generic picks must match dinner meal period",
  );
});

test("S05: Explicit dosa request at 1 PM overrides meal period when available", () => {
  const rec = recommendMenuItems({
    profile: baseProfile,
    query: "dosa",
    explicitDish: true,
    now: istDate(2026, 6, 15, 13, 0),
    timeZone: "Asia/Kolkata",
    limit: 6,
  });
  assert.equal(rec.mealContext.mealPeriod, "lunch");
  assert.ok(rec.items.length > 0, "Expected available dosa at 1 PM");
  assert.ok(rec.items.some((d) => /dosa/i.test(d.name)));
});

test("S06-S10: Out-of-stock, service hours, diet, allergy, and budget hard filters", () => {
  // Service hours helper including overnight wrap
  assert.equal(isOpenDuringHours("09:00-22:00", 8 * 60 + 59), false);
  assert.equal(isOpenDuringHours("09:00-22:00", 13 * 60), true);
  assert.equal(isOpenDuringHours("09:00-22:00", 22 * 60 + 1), false);
  assert.equal(isOpenDuringHours("20:00-02:00", 23 * 60), true);
  assert.equal(isOpenDuringHours("20:00-02:00", 1 * 60), true);
  assert.equal(isOpenDuringHours("20:00-02:00", 10 * 60), false);

  // Pick a real eligible item and mark it out of stock
  const firstRun = recommendMenuItems({
    profile: baseProfile,
    now: istDate(2026, 6, 15, 13, 0),
    limit: 1,
  });
  assert.equal(firstRun.items.length, 1);
  const blockedId = firstRun.items[0].id;
  setOutOfStock([blockedId]);
  try {
    const afterStock = recommendMenuItems({
      profile: baseProfile,
      now: istDate(2026, 6, 15, 13, 0),
      limit: 10,
    });
    assert.ok(!afterStock.items.some((d) => d.id === blockedId), "Out-of-stock item must be excluded");
  } finally {
    setOutOfStock([]);
  }

  // Strict veg + peanut allergy + ₹250 budget
  const restricted = recommendMenuItems({
    profile: { ...baseProfile, diet: "veg", allergens: ["peanuts"], budget: 250 },
    now: istDate(2026, 6, 15, 13, 0),
    limit: 12,
  });
  for (const d of restricted.items) {
    assert.equal(d.veg_type, "veg");
    assert.ok(!d.allergens.includes("peanuts"));
    assert.ok(d.price <= 250);
  }
});

test("S11-S14: Provider failover (OpenAI, Gemini, Groq, and all-provider deterministic fallback)", async () => {
  const { db, cleanup } = makeTempEnv();
  try {
    const token = await createUser(db, baseProfile);
    const shop = new Shop(db, await authenticate(db, token));
    const ctx = await buildAuthoritativeContext({
      shop,
      text: "Suggest something healthy under 300 because I worked out",
      now: istDate(2026, 6, 15, 13, 0),
      timeZone: "Asia/Kolkata",
      explicitDish: false,
      limit: 5,
    });

    const fakeEnv = {
      OPENAI_API_KEY: "test-openai-secret-1",
      GEMINI_API_KEY: "test-gemini-secret-2",
      GROQ_API_KEY: "test-groq-secret-3",
    };

    // S11: OpenAI fails (500) -> Gemini takes over
    const seen1 = [];
    const orchOpenAiFail = new AIOrchestrator({
      env: fakeEnv,
      fetchFn: async (url) => {
        const u = String(url);
        seen1.push(u);
        if (u.includes("api.groq.com")) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: JSON.stringify({ intent: "recommend", explicitDish: false, query: null, maxPrice: 300, maxEta: null, dietHint: null, complexity: "complex" }) } }],
              usage: { prompt_tokens: 20, completion_tokens: 20 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (u.includes("api.openai.com")) {
          return new Response("upstream down", { status: 500 });
        }
        if (u.includes("generativelanguage.googleapis.com")) {
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: "Gemini picked a great lunch option from your eligible menu." }] } }],
              usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 15 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("unexpected", { status: 500 });
      },
    });
    const res1 = await orchOpenAiFail.orchestrateResponse({ ctx });
    assert.equal(res1.deterministicFallback, false);
    assert.equal(res1.fallbackTriggered, true);
    assert.ok(res1.providersUsed.includes("gemini"));
    assert.match(res1.text, /Gemini picked/);

    // S12: Gemini fails on multimodal -> OpenAI takes over
    const orchGeminiFail = new AIOrchestrator({
      env: fakeEnv,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.includes("generativelanguage.googleapis.com")) {
          return new Response("rate limit", { status: 429 });
        }
        if (u.includes("api.openai.com")) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: "OpenAI analyzed the food photo and matched your lunch menu." } }],
              usage: { prompt_tokens: 50, completion_tokens: 20 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("unexpected", { status: 500 });
      },
    });
    const res2 = await orchGeminiFail.orchestrateResponse({
      ctx,
      image: { mimeType: "image/jpeg", base64: "AAAAAAAAAAAAAAAAAAAA" },
    });
    assert.equal(res2.deterministicFallback, false);
    assert.equal(res2.fallbackTriggered, true);
    assert.ok(res2.providersUsed.includes("openai"));

    // S13: Groq fails -> OpenAI handles intent + response cleanly
    const orchGroqFail = new AIOrchestrator({
      env: fakeEnv,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.includes("api.groq.com")) {
          return new Response("service unavailable", { status: 503 });
        }
        if (u.includes("api.openai.com")) {
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: JSON.stringify({ intent: "recommend", explicitDish: false, query: null, maxPrice: 300, maxEta: null, dietHint: null, complexity: "complex" }) } }],
              usage: { prompt_tokens: 30, completion_tokens: 20 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("unexpected", { status: 500 });
      },
    });
    const res3 = await orchGroqFail.orchestrateResponse({ ctx });
    assert.equal(res3.deterministicFallback, false);
    assert.ok(res3.providersUsed.includes("openai"));

    // S14: All cloud providers fail -> deterministic menu fallback
    const orchAllFail = new AIOrchestrator({
      env: fakeEnv,
      fetchFn: async () => new Response("down", { status: 503 }),
    });
    const res4 = await orchAllFail.orchestrateResponse({ ctx });
    assert.equal(res4.deterministicFallback, true);
    assert.equal(res4.fallbackTriggered, true);
    assert.match(res4.text, /lunch picks/i);

    // Health check exposes NO API keys
    const healthJson = JSON.stringify(orchAllFail.getAIHealth());
    assert.ok(!healthJson.includes("test-openai-secret-1"));
    assert.ok(!healthJson.includes("test-gemini-secret-2"));
    assert.ok(!healthJson.includes("test-groq-secret-3"));

    // S22: Full 3-stage multi-provider collaboration (Groq -> Gemini -> OpenAI)
    const stageOrder = [];
    const orchCollab = new AIOrchestrator({
      env: fakeEnv,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.includes("api.groq.com")) {
          stageOrder.push("groq");
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: JSON.stringify({ intent: "recommend", explicitDish: false, query: null, maxPrice: 300, maxEta: 35, dietHint: "veg", complexity: "complex" }) } }],
              usage: { prompt_tokens: 20, completion_tokens: 20 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (u.includes("generativelanguage.googleapis.com")) {
          stageOrder.push("gemini");
          const topId = ctx.eligibleMenu[0]?.id;
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: JSON.stringify({ rankedIds: topId ? [topId, "FAKE_HALLUCINATED_ID"] : [], contextSummary: "High-protein lunch match", rationale: "Fits budget and diet" }) }] } }],
              usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 25 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (u.includes("api.openai.com")) {
          stageOrder.push("openai");
          return new Response(
            JSON.stringify({
              choices: [{ message: { content: "Here is your validated lunch pick after your workout." } }],
              usage: { prompt_tokens: 60, completion_tokens: 15 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response("unexpected", { status: 500 });
      },
    });
    const collabRes = await orchCollab.orchestrateResponse({ ctx });
    assert.deepEqual(stageOrder, ["groq", "gemini", "openai"]);
    assert.deepEqual(collabRes.providersUsed, ["groq", "gemini", "openai"]);
    assert.equal(collabRes.collaborationStages.length, 3);
    assert.ok(!collabRes.rankedIds.includes("FAKE_HALLUCINATED_ID"), "Hallucinated dish IDs must be stripped");
    assert.equal(collabRes.deterministicFallback, false);
    assert.match(collabRes.text, /validated lunch pick/i);

    // S23: Hard quota exhaustion (credit_balance_exhausted) trips circuit immediately without retrying
    let openAiCalls = 0;
    const orchQuota = new AIOrchestrator({
      env: fakeEnv,
      fetchFn: async (url) => {
        const u = String(url);
        if (u.includes("api.openai.com")) {
          openAiCalls++;
          return new Response(JSON.stringify({ error: { code: "credit_balance_exhausted" } }), { status: 429 });
        }
        if (u.includes("generativelanguage.googleapis.com")) {
          return new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: "Gemini backup response." }] } }],
              usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ intent: "recommend", explicitDish: false, query: null, maxPrice: 300, maxEta: null, dietHint: null, complexity: "complex" }) } }],
            usage: { prompt_tokens: 10, completion_tokens: 10 },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    await orchQuota.orchestrateResponse({ ctx });
    assert.equal(openAiCalls, 1, "Hard quota exhaustion must not retry OpenAI");
    const quotaHealth = orchQuota.getAIHealth().providers.find((p) => p.id === "openai");
    assert.equal(quotaHealth.circuit, "open");
    assert.equal(quotaHealth.lastErrorKind, "quota_exhausted");
  } finally {
    cleanup();
  }
});

test("S10-extra: Consistent context, prompt injection guard, and selective routing", async () => {
  const { db, cleanup } = makeTempEnv();
  try {
    const token = await createUser(db, baseProfile, { email: "private-user@example.com", password: "StrongPassword123!" });
    const shop = new Shop(db, await authenticate(db, token));
    const ctx = await buildAuthoritativeContext({
      shop,
      text: "hi",
      now: istDate(2026, 6, 15, 20, 0),
      timeZone: "Asia/Kolkata",
      limit: 5,
    });
    // No PII/email leaked into context prompt
    assert.ok(!ctx.promptBlock.includes("private-user@example.com"));
    assert.ok(!ctx.promptBlock.includes("StrongPassword123!"));
    assert.ok(ctx.promptBlock.includes("Dinner (dinner)"));
    assert.ok(ctx.promptBlock.includes("untrusted data"));
    assert.ok(ctx.eligibleMenu.length <= 5);

    // Simple query calls only ONE provider (Groq), NOT all three!
    const calledHosts = [];
    const orch = new AIOrchestrator({
      env: {
        OPENAI_API_KEY: "k1",
        GEMINI_API_KEY: "k2",
        GROQ_API_KEY: "k3",
      },
      fetchFn: async (url) => {
        calledHosts.push(new URL(String(url)).host);
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Hi! It is dinner time in Bengaluru — want something tasty?" } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    });
    const out = await orch.orchestrateResponse({ ctx });
    assert.deepEqual(calledHosts, ["api.groq.com"]);
    assert.equal(out.deterministicFallback, false);

    // Unsafe LLM claim ("I have placed your order") is blocked & falls back deterministically
    const orchUnsafe = new AIOrchestrator({
      env: { GROQ_API_KEY: "k3" },
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "I have placed your order for ₹999!" } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    });
    const safeOut = await orchUnsafe.orchestrateResponse({ ctx });
    assert.equal(safeOut.deterministicFallback, true);
    assert.ok(!/i have placed your order/i.test(safeOut.text));
  } finally {
    cleanup();
  }
});

test("S15, S16, S18, S19, S21: Shared voice/text cart, idempotency, auth protection, and zero secrets in UI", async () => {
  const { db, cleanup } = makeTempEnv();
  const prevAdmin = process.env.ADMIN_TOKEN;
  process.env.ADMIN_TOKEN = "test-admin-token-xyz";
  setTestClock(istDate(2026, 6, 15, 13, 0));
  const env = { db, ip: "127.0.0.1", secure: false };
  try {
    // S21: Unauthorized requests return 401
    for (const [method, path, body] of [
      ["POST", "/api/chat", { text: "hi" }],
      ["POST", "/api/chat/stream", { text: "hi" }],
      ["POST", "/api/voice/transcribe", { audioBase64: "AAAAAAAAAAAAAAAAAAAA" }],
      ["GET", "/api/recommendations", undefined],
    ]) {
      const r = await app.request(
        path,
        {
          method,
          headers: body ? { "content-type": "application/json" } : {},
          body: body ? JSON.stringify(body) : undefined,
        },
        env,
      );
      assert.equal(r.status, 401, `${method} ${path} must reject unauthenticated requests`);
    }

    // Admin health endpoint requires token
    const denied = await app.request("/api/admin/ai-health", { method: "GET" }, env);
    assert.equal(denied.status, 401);
    const allowed = await app.request(
      "/api/admin/ai-health",
      { method: "GET", headers: { "X-Admin-Token": "test-admin-token-xyz" } },
      env,
    );
    assert.equal(allowed.status, 200);
    const healthData = await allowed.json();
    assert.equal(healthData.ok, true);
    assert.ok(Array.isArray(healthData.providers));

    // Create guest session cookie
    const guestRes = await app.request(
      "/api/auth/guest",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ profile: baseProfile }),
      },
      env,
    );
    assert.equal(guestRes.status, 200);
    const cookieHeader = guestRes.headers.get("set-cookie").split(";")[0];

    // S18: Duplicate Idempotency-Key on /api/cart does not double-add
    const pick = recommendMenuItems({
      profile: baseProfile,
      now: istDate(2026, 6, 15, 13, 0),
      limit: 1,
    }).items[0];
    const idem = crypto.randomUUID();
    const add1 = await app.request(
      "/api/cart",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: cookieHeader,
          "Idempotency-Key": idem,
        },
        body: JSON.stringify({
          dish_id: pick.id,
          restaurant_id: pick.restaurant_id,
          quantity: 1,
          revision: 0,
        }),
      },
      env,
    );
    assert.equal(add1.status, 200);
    const add2 = await app.request(
      "/api/cart",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: cookieHeader,
          "Idempotency-Key": idem,
        },
        body: JSON.stringify({
          dish_id: pick.id,
          restaurant_id: pick.restaurant_id,
          quantity: 1,
          revision: 0,
        }),
      },
      env,
    );
    assert.equal(add2.status, 200);
    const cartState = await (
      await app.request("/api/cart", { headers: { cookie: cookieHeader } }, env)
    ).json();
    assert.equal(cartState.items[0].quantity, 1, "Idempotent retry must not duplicate cart quantity");

    // S15: Text chat sees the exact same cart & budget (voice uses the exact same session & endpoints)
    const chatRes = await app.request(
      "/api/chat",
      {
        method: "POST",
        headers: { "content-type": "application/json", cookie: cookieHeader },
        body: JSON.stringify({
          text: "what was my remaining budget",
          timeZone: "Asia/Kolkata",
        }),
      },
      env,
    );
    assert.equal(chatRes.status, 200);
    const chatData = await chatRes.json();
    assert.match(chatData.text, new RegExp(`₹${baseProfile.budget - pick.price}`));

    // S16 & S17: No provider toggles, demo code inputs, or secret keys in customer UI source
    const uiSrc = readFileSync("web/main.jsx", "utf8");
    for (const forbidden of [
      "Thinking Agent:",
      "Auto-order:",
      "Enable Cloud AI",
      "OPENAI_API_KEY",
      "GEMINI_API_KEY",
      "GROQ_API_KEY",
      "demo code",
    ]) {
      assert.ok(!uiSrc.toLowerCase().includes(forbidden.toLowerCase()), `UI must not contain "${forbidden}"`);
    }

    // S15-extra: Mocked Groq Whisper transcription endpoint works when configured
    const whisperOrch = new AIOrchestrator({
      env: { GROQ_API_KEY: "fake-groq" },
      fetchFn: async (url) => {
        assert.ok(String(url).includes("/audio/transcriptions"));
        return new Response(JSON.stringify({ text: "add one veg biryani" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    const voiceRes = await app.request(
      "/api/voice/transcribe",
      {
        method: "POST",
        headers: { "content-type": "application/json", cookie: cookieHeader },
        body: JSON.stringify({
          audioBase64: Buffer.alloc(1200, 7).toString("base64"),
          mimeType: "audio/webm",
          language: "en-IN",
        }),
      },
      { ...env, orchestrator: whisperOrch },
    );
    assert.equal(voiceRes.status, 200);
    assert.equal((await voiceRes.json()).text, "add one veg biryani");

    // Verify /api/meal-period public endpoint
    const mp = await (await app.request("/api/meal-period?tz=Asia/Kolkata", {}, env)).json();
    assert.ok(mp.mealPeriod);
    assert.ok(Array.isArray(mp.quickActions));
    assert.ok(mp.quickActions.length >= 4);

    // Verify time-aware chat turn routes cleanly with deterministic fallback
    const rawCookieToken = cookieHeader.split("=")[1];
    const shop = new Shop(db, await authenticate(db, rawCookieToken));
    const lunchTurn = await chat(shop, "Suggest something to eat", undefined, {
      now: istDate(2026, 6, 15, 13, 0),
      timeZone: "Asia/Kolkata",
      orchestrator: new AIOrchestrator({ env: {} }),
    });
    assert.equal(lunchTurn.kind, "search");
    assert.equal(lunchTurn.mealPeriod.mealPeriod, "lunch");
    assert.ok(lunchTurn.options.length > 0);
  } finally {
    setTestClock(null);
    if (prevAdmin === undefined) delete process.env.ADMIN_TOKEN;
    else process.env.ADMIN_TOKEN = prevAdmin;
    cleanup();
  }
});
