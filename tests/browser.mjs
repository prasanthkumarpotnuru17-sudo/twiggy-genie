import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  for (let width of [1440, 390]) {
    const p = await b.newPage({
      viewport: { width, height: 900 },
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(12000);
    p.on("pageerror", console.error);
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).last().click();
    const say = async (text) => {
      await p.getByLabel("Message Genie").fill(text);
      const r = p.waitForResponse((r) => r.url().endsWith("/api/chat"));
      await click("Send");
      const result = await (await r).json();
      console.log(text, result.kind, result.text);
      await p.getByLabel("Send").waitFor();
      return result;
    };
    let t = Date.now();
    await p.goto(process.env.BASE_URL || "http://127.0.0.1:3031");
    await p.getByText("Bengaluru").waitFor();
    await p.evaluate(() => document.fonts.ready);
    console.log(width, "ready ms", Date.now() - t);
    await p.screenshot({
      path: "evidence/after" + width + ".png",
      fullPage: true,
    });
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    for (let n of ["Profile", "Bengaluru", "Explore", "Orders", "Cart 0"]) {
      await click(n);
      await click("Close");
    }
    await say("shw me pani purri pls");
    await say("add 2 regular pani puri");
    assert.equal((await say("What is 3 × 4?")).text, "3 × 4 = 12");
    assert.equal((await say("Show my cart")).cart.total, 184);
    await say("compare regular and special pani puri. Which is less spicy?");
    await p.screenshot({ path: "evidence/chat" + width + ".png" });
    await click("Cart 2");
    await click("Review order");
    await click("Confirm demo order · ₹184");
    await p.getByText(/PLACED/).waitFor();
    await click("Close");
    await click("New chat");
    await click("Desserts");
    await p.getByText("Rasmalai", { exact: true }).waitFor();
    await p.evaluate(() => {
      Object.defineProperty(window, "speechSynthesis", {
        value: {
          speak() {
            window.playing = true;
          },
          cancel() {
            window.playing = false;
          },
        },
      });
      window.SpeechRecognition = class {
        start() {
          window.rec = this;
        }
        abort() {
          this.onend();
        }
      };
    });
    await click("Read aloud");
    assert.equal(await p.evaluate(() => window.playing), true);
    await click("Voice input");
    assert.equal(await p.evaluate(() => window.playing), false);
    await p.evaluate(() => {
      window.rec.onresult({
        results: [{ 0: { transcript: "add 5" }, isFinal: false }],
      });
    });
    assert.equal(await p.getByLabel("Message Genie").inputValue(), "");
    await p.evaluate(() => {
      window.rec.onresult({
        results: [{ 0: { transcript: "show my cart" }, isFinal: true }],
      });
      window.rec.onend();
    });
    assert.equal(
      await p.getByLabel("Message Genie").inputValue(),
      "show my cart",
    );
    await click("Cart 0");
    await click("Close");
    console.log(
      "simulated stop on microphone activation and transcript gating passed",
      width,
    );
    await p.route("**/api/chat", (r) => r.abort(), { times: 1 });
    await p.getByLabel("Send").click();
    await p.getByRole("alert").waitFor();
    assert.equal((await say("show cart")).cart.total, 0);
    console.log("passed", width);
  }
} finally {
  await b.close();
}
