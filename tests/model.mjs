import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.BASE_URL || "http://127.0.0.1:3032";
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const p = await b.newPage();
  await p.goto(base);
  await p.getByText("Bengaluru").waitFor();
  for (const text of [
    "What is the capital of France?",
    "Write a two-line birthday wish for a friend who loves pizza.",
    "I would love a bowl of biryani, anything vegetarian under ₹250?",
    "What is in my cart and how much is it?",
  ]) {
    const start = Date.now();
    await p.getByLabel("Message Genie").fill(text);
    const wait = p.waitForResponse((r) => r.url().endsWith("/api/chat"), {
      timeout: 60000,
    });
    await p.getByLabel("Send").click();
    const r = await (await wait).json();
    console.log(
      Date.now() - start,
      text,
      r.kind,
      r.text,
      r.options?.map((o) => o.name),
    );
    if (text.includes("France")) assert.match(r.text, /Paris/i);
    if (text.includes("birthday")) {
      assert.equal(r.text.trim().split("\n").length, 2);
      assert.match(r.text, /pizza/i);
    }
    if (text.includes("biryani"))
      assert.ok(
        r.options.length &&
          r.options.every((d) => d.price <= 250 && d.veg_type === "veg"),
      );
    await p.getByLabel("Send").waitFor();
    assert.equal(
      (await (await p.request.get(base + "/api/cart")).json()).total,
      0,
    );
  }
  await p.screenshot({ path: "evidence/model.png", fullPage: true });
} finally {
  await b.close();
}
