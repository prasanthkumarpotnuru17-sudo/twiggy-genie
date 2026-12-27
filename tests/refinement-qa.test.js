import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { localDatabase } from "../server/local.ts";
import { createUser, authenticate } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { parseProfile } from "../server/model.ts";
import { chat } from "../server/agent.ts";
import { AIOrchestrator } from "../server/ai-orchestrator.ts";
import { analyzeWavSilence } from "../server/voice-vad.ts";
import { setTestClock } from "../server/availability.ts";

setTestClock("2026-06-15T05:30:00Z"); // 11:00 IST open kitchens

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

test("REF-01: Negative intents (English, typos, Telugu వద్దు & కాకుండా, spice, fried, except)", async (t) => {
  const { ask } = await setup(t, { city: "Hyderabad", diet: "nonveg", budget: 800 });

  for (const [q, forbidden] of [
    ["No chicken", /chicken/i],
    ["No chiken", /chicken/i],
    ["Dont want biryani", /biryani/i],
    ["Biryani వద్దు, ఇంకేమైనా చెప్పు", /biryani/i],
    ["Chicken కాకుండా", /chicken/i],
    ["No fried food", /fried/i],
    ["Anything except pizza", /pizza/i],
  ]) {
    const r = await ask(q, { conversationId: crypto.randomUUID() });
    assert.ok(
      (r.options ?? []).every((d) => !forbidden.test(d.name)),
      `Query "${q}" leaked forbidden dish: ${JSON.stringify(r.options?.map((d) => d.name))}`,
    );
  }

  for (const q of ["Not spicy", "Less spicy"]) {
    const r = await ask(q, { conversationId: crypto.randomUUID() });
    assert.ok(
      (r.options ?? []).every((d) => d.spice_level <= 2),
      `Query "${q}" returned spicy dish`,
    );
  }
});

test("REF-02: Strict active budget constraint blocks adding pricier named item", async (t) => {
  const { ask, shop } = await setup(t, { city: "Bengaluru", diet: "veg", budget: 1000 });
  const r1 = await ask("Show dishes under ₹150");
  assert.ok(r1.options.length > 0);
  assert.ok(r1.options.every((d) => d.price <= 150));

  const r2 = await ask("Add South Indian Breakfast Combo"); // ₹195 > active ₹150 limit!
  assert.equal(r2.kind, "clarify");
  assert.match(r2.text, /₹195.*₹150/);
  assert.equal((await shop.view()).total, 0, "Cart must stay empty when active ₹150 limit is violated");
});

test("REF-03: Immutable recommendation metadata & exact cart transparency copy", async (t) => {
  const { ask, shop } = await setup(t, { city: "Bengaluru", diet: "veg", budget: 1000 });
  const list = await ask("show masala dosa");
  assert.ok(list.options.length > 0);
  list.options.forEach((d, idx) => {
    assert.equal(d.position, idx + 1);
    assert.equal(d.dish_id, d.id);
    assert.ok(d.restaurant_id);
    assert.equal(d.displayed_price, d.price);
    assert.equal(d.recommendation_message_id, list.viewId);
    assert.equal(d.available, true);
  });

  const add = await ask("add 2 masala dosa");
  assert.equal(add.kind, "edit");
  assert.match(add.text, /Added 2 × .+ at ₹\d+ each\./);
  assert.match(add.text, /Cart subtotal: ₹\d+\./);
  assert.equal((await shop.view()).items[0].quantity, 2);
});

test("REF-04: Ambiguous single-word 'add 2 masala' asks clarification instead of guessing", async (t) => {
  const { ask, shop } = await setup(t, { city: "Bengaluru", diet: "veg", budget: 1000 });
  const r = await ask("Add 2 masala");
  assert.equal(r.kind, "clarify");
  assert.match(r.text, /Multiple dishes match/i);
  assert.equal((await shop.view()).total, 0);
});

test("REF-05: Independent multimodal identification works even when all restaurants are closed", async (t) => {
  const db = localDatabase();
  t.after(() => {
    setTestClock("2026-06-15T05:30:00Z");
    db.close();
  });
  const closedAt2325 = new Date(Date.UTC(2026, 5, 15, 23, 25, 0) - 5.5 * 3600_000);
  const shop = new Shop(
    db,
    await authenticate(db, await createUser(db, parseProfile({ city: "Bengaluru", diet: "veg", budget: 500 }))),
  );

  // Mock Gemini identifying biryani while Bengaluru is closed at 23:25 IST
  const orchFood = new AIOrchestrator({
    env: { GEMINI_API_KEY: "fake-g" },
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      isFood: true,
                      dishName: "Veg Biryani",
                      confidence: "high",
                      uncertain: false,
                      multipleDishes: false,
                      summary: "Fragrant spiced rice with vegetables and raita.",
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });
  const rFood = await chat(shop, "What food is this?", undefined, {
    now: closedAt2325,
    timeZone: "Asia/Kolkata",
    image: { mimeType: "image/jpeg", base64: "AAAAAAAAAAAAAAAAAAAA" },
    orchestrator: orchFood,
  });
  assert.equal(rFood.identifiedFood, "Veg Biryani");
  assert.match(rFood.text, /Veg Biryani/i);
  assert.match(rFood.text, /05:00/);
  assert.equal(rFood.options.length, 0, "Closed restaurants must NOT be shown as orderable");

  // Non-food photo rejected gracefully
  const orchNonFood = new AIOrchestrator({
    env: { GEMINI_API_KEY: "fake-g" },
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      isFood: false,
                      dishName: "laptop",
                      confidence: "high",
                      uncertain: false,
                      multipleDishes: false,
                      summary: "This photo appears to show a laptop keyboard.",
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
  });
  const rNonFood = await chat(shop, "What is this?", undefined, {
    now: closedAt2325,
    timeZone: "Asia/Kolkata",
    image: { mimeType: "image/jpeg", base64: "AAAAAAAAAAAAAAAAAAAA" },
    orchestrator: orchNonFood,
  });
  assert.match(rNonFood.text, /doesn’t look like a food dish/i);
  assert.equal(rNonFood.options.length, 0);
});

test("REF-06: Adaptive RMS silence gate rejects empty/silence WAV and accepts speech WAV", () => {
  // Empty buffer
  assert.equal(analyzeWavSilence(new Uint8Array(0)).empty, true);
  assert.equal(analyzeWavSilence(new Uint8Array(0)).isSilent, true);

  // Build pure silence WAV (1s)
  const silence = Buffer.alloc(44 + 32000);
  silence.write("RIFF", 0);
  silence.writeUInt32LE(36 + 32000, 4);
  silence.write("WAVE", 8);
  silence.write("fmt ", 12);
  silence.writeUInt32LE(16, 16);
  silence.writeUInt16LE(1, 20);
  silence.writeUInt16LE(1, 22);
  silence.writeUInt32LE(16000, 24);
  silence.writeUInt32LE(32000, 28);
  silence.writeUInt16LE(2, 32);
  silence.writeUInt16LE(16, 34);
  silence.write("data", 36);
  silence.writeUInt32LE(32000, 40);
  assert.equal(analyzeWavSilence(silence).isSilent, true);

  // Real generated speech WAVs (if present in scratch) must PASS through
  const speechPath =
    "C:/Users/potnu/.gemini/antigravity/brain/ac9776a1-13b4-4886-9e27-bedc3f990fc7/scratch/audio/clear-add-2-dosa.wav";
  if (existsSync(speechPath)) {
    const res = analyzeWavSilence(readFileSync(speechPath));
    assert.equal(res.isSilent, false, `Real speech WAV should pass VAD: ${JSON.stringify(res)}`);
  }
  const noisyPath =
    "C:/Users/potnu/.gemini/antigravity/brain/ac9776a1-13b4-4886-9e27-bedc3f990fc7/scratch/audio/noisy-add-2-dosa.wav";
  if (existsSync(noisyPath)) {
    const res = analyzeWavSilence(readFileSync(noisyPath));
    assert.equal(res.isSilent, false, `Noisy speech WAV should pass VAD: ${JSON.stringify(res)}`);
  }
});
