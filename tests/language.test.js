import test from "node:test";
import assert from "node:assert/strict";
import { respond } from "../server/language.ts";
import { localDatabase } from "../server/local.ts";
import { createUser, authenticate } from "../server/auth.ts";
import { Shop } from "../server/commerce.ts";
import { parseProfile } from "../server/model.ts";
import { chat } from "../server/agent.ts";
import { setTestClock } from "../server/availability.ts";
setTestClock("2026-06-15T05:30:00Z"); // 11:00 IST

delete process.env.GENIE_GGUF;
process.env.OLLAMA_MODEL = "simulated";
function mock(t, answers) {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, { body, signal }) => {
    assert.equal(url, "http://127.0.0.1:11434/api/chat");
    seen.push(JSON.parse(body).messages);
    signal.throwIfAborted();
    const value = answers.shift();
    if (value instanceof Error) throw value;
    return Response.json({ message: { content: value } });
  });
  return seen;
}
test("L01 no invalid answer, timeout, disconnected or action claim treated as success", async (t) => {
  mock(t, [
    "",
    new DOMException("deadline", "TimeoutError"),
    new Error("offline"),
    "I placed your order.",
    "A genuine reply",
  ]);
  for (const re of [/verify/i, /timed out/i, /unavailable/i, /verify/i]) {
    const result = await respond("Example", undefined, [], false);
    assert.equal(result.kind, "clarify");
    assert.match(result.text, re);
  }
  const c = new AbortController();
  c.abort();
  await assert.rejects(respond("Example", undefined, [], false, c.signal));
});
test("L02 fresh topic and writing never send a previous guest cart, eligibility or irrelevant request", async (t) => {
  const seen = mock(t, ["An independent poem", "Laos", "Vientiane"]);
  const db = localDatabase();
  t.after(() => db.close());
  const s = new Shop(
    db,
    await authenticate(db, await createUser(db, parseProfile({}))),
  );
  await chat(s, "Add Mysore Masala Dosa");
  const cartBefore = await s.view();
  assert.equal(cartBefore.total, 343);
  await chat(s, "Write a short poem about a forest.");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].length, 2);
  assert.doesNotMatch(JSON.stringify(seen), /Mysore Masala Dosa|City centre|₹343/i);
  assert.equal((await s.view()).total, 343);
  assert.equal((await s.orders()).length, 0);
  // Multi-turn writing guard: respond() keeps context strictly scoped
  const r1 = await respond("What country is Vientiane in?", undefined, [], false);
  assert.equal(r1.text, "Laos");
  const r2 = await respond(
    "And its capital?",
    undefined,
    [
      { role: "user", content: "What country is Vientiane in?" },
      { role: "assistant", content: "Laos" },
    ],
    false,
  );
  assert.equal(r2.text, "Vientiane");
  assert.ok(JSON.stringify(seen[2]).includes("Laos"));
});
test("L03 reject unverifiable English to Telugu output and retry with other input", async (t) => {
  mock(t, ["Good afternoon", "స్వాగతం", "Welcome", "ఆపిల్", "Apple."]);
  for (const q of [
    "Translate 'good morning' into Telugu.",
    'Translate "orange" to Telugu',
  ]) {
    const result = await respond(q, undefined, [], true);
    assert.equal(result.kind, "clarify");
    assert.match(result.text, /translation/i);
  }
  const result = await respond(
    "Translate apple into Telugu",
    undefined,
    [],
    true,
  );
  assert.equal(result.kind, "general");
  assert.match(result.text, /ఆపిల్/);
});
