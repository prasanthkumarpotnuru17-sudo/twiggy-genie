import { chromium } from "playwright";
import { expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const base = process.env.BASE_URL || "http://127.0.0.1:3870";
const output = process.env.TEST_OUTPUT || "/tmp/twiggy-ui";
mkdirSync(output, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const btn = (p, name) => p.getByRole("button", { name, exact: true }).last();
const click = (p, name) => btn(p, name).click();
const field = (p) => p.getByLabel("Message Genie");
const shot = async (p, name) => {
  await p.waitForTimeout(300);
  await p.screenshot({ path: join(output, name + ".png") });
};
const open = async (ctx) => {
  const p = await ctx.newPage();
  p.setDefaultTimeout(30000);
  await p.goto(base);
  await p.getByText("Bengaluru", { exact: true }).waitFor();
  return p;
};
async function say(p, text) {
  const start = performance.now();
  await field(p).fill(text);
  const res = p.waitForResponse((r) => r.url().endsWith("/api/chat"));
  await field(p).press("Enter");
  const r = await (await res).json();
  await btn(p, "Send").waitFor();
  console.log(
    text,
    r.text || r.message,
    Math.round(performance.now() - start) + "ms",
  );
  return r;
}
async function total(p) {
  return (await (await p.request.get(base + "/api/cart")).json()).total;
}
async function check(id, test, expectedOrders = 0) {
  if (process.env.UI_ONLY && !process.env.UI_ONLY.split(",").includes(id))
    return;
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 850 },
    reducedMotion: "reduce",
  });
  let p;
  try {
    p = await open(ctx);
    await test(p, ctx);
    const orders = (await (await p.request.get(base + "/api/orders")).json())
      .orders;
    expect(orders).toHaveLength(expectedOrders);
    console.log("PASS", id, "total", await total(p), "orders", orders.length);
  } catch (e) {
    console.error("FAIL", id, e.message);
    process.exitCode = 1;
    if (p) await shot(p, id + "-failure");
  } finally {
    await ctx.close();
  }
}
try {
  await check("UI01", async (p) => {
    let clipped = [];
    for (const width of [
      320, 360, 375, 390, 740, 741, 768, 820, 900, 901, 1024,
    ]) {
      await p.setViewportSize({ width, height: 844 });
      if (
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        )
      )
        clipped.push(width);
    }
    await p.setViewportSize({ width: 320, height: 844 });
    await click(p, "Explore");
    await btn(p, "Add Veg Burger").waitFor();
    await p
      .getByPlaceholder("Search dishes and restaurants")
      .fill("  burGER  ");
    await shot(p, "explore320");
    expect(clipped).toEqual([]);
    await expect(p.getByRole("dialog")).toHaveAccessibleName("Explore");
    await expect(btn(p, "Add Veg Burger")).toBeVisible();
    expect(
      await p
        .locator("dialog select")
        .evaluateAll((es) => es.every((el) => el.clientWidth >= 135)),
    ).toBeTruthy();
  });
  await check("UI02", async (p) => {
    await click(p, "Explore");
    await p.keyboard.press("Escape");
    await expect(btn(p, "Explore")).toBeFocused();
    await say(p, "What is 3 × 4?");
    await expect(field(p)).toBeFocused();
    await expect(p.locator('[aria-live="polite"]')).toContainText("3 × 4 = 12");
    await field(p).fill("old draft");
    await click(p, "New chat");
    await expect(field(p)).toHaveValue("");
  });
  await check("UI03", async (p) => {
    await click(p, "Explore");
    await btn(p, "Add Rasmalai").waitFor();
    await click(p, "Close");
    await click(p, "Profile");
    await p.locator("[name=allergens]").fill("dairy");
    await click(p, "Save preferences");
    await expect(p.getByRole("dialog")).toHaveCount(0);
    await p.route("**/api/restaurants", (route) => route.abort(), { times: 1 });
    await click(p, "Explore");
    await p.getByRole("alert").first().waitFor();
    await shot(p, "old-menu");
    await expect(p.locator("dialog article")).toHaveCount(0);
    await click(p, "Retry menu");
    await btn(p, "Add Veg Burger").waitFor();
    await expect(btn(p, "Add Rasmalai")).toHaveCount(0);
  });
  await check("UI04", async (p) => {
    await say(p, "Show me pani puri within 30 minutes");
    let release, committed;
    const held = new Promise((r) => (release = r)),
      seen = new Promise((r) => (committed = r));
    await p.route(
      "**/api/chat",
      async (route) => {
        const response = await route.fetch();
        committed();
        await held;
        await route.fulfill({ response }).catch(() => {});
      },
      { times: 1 },
    );
    await field(p).fill("Add first");
    await click(p, "Send");
    await seen;
    await click(p, "Stop");
    release();
    await btn(p, "Send").waitFor();
    await shot(p, "interrupted");
    console.log(
      "stop",
      await total(p),
      "header",
      await p.locator("nav b").innerText(),
    );
    await expect(btn(p, "Cart 1")).toBeVisible();
    await field(p).fill("Add first");
    await click(p, "Send");
    await btn(p, "Repeat action").waitFor();
    expect(await total(p)).toBe(92);
    await click(p, "Repeat action");
    await btn(p, "Cart 2").waitFor();
    expect(await total(p)).toBe(184);
  });
  await check("UI05", async (p, ctx) => {
    await say(p, "Show me pani puri within 30 minutes");
    const b = await open(ctx);
    await say(b, "Desserts");
    await say(p, "Add first");
    await shot(p, "first-in-a");
    expect(await total(p)).toBe(92);
    await expect(btn(b, "Cart 1")).toBeVisible();
    await click(b, "Cart 1");
    await expect(b.getByRole("dialog")).toContainText("₹92");
    await b.reload();
    await btn(b, "Cart 1").waitFor();
    await say(b, "Add first");
    expect(await total(b)).toBe(92);
  });
  await check("UI06", async (p, ctx) => {
    await say(p, "Desserts");
    const b = await open(ctx);
    await click(b, "Explore");
    await btn(b, "Add Rasmalai").waitFor();
    await say(p, "I have a tree nut allergy");
    await say(p, "Add first");
    await shot(p, "disclosure");
    await expect(btn(p, "Add Rasmalai")).toHaveCount(0);
    expect(await total(p)).toBe(0);
    await expect(btn(b, "Add Rasmalai")).toHaveCount(0);
    expect(
      (await (await p.request.get(base + "/api/profile")).json()).profile
        .allergens,
    ).toEqual([]);
    await click(p, "Save allergies to profile");
    await expect
      .poll(
        async () =>
          (await (await p.request.get(base + "/api/profile")).json()).profile
            .allergens,
      )
      .toContain("tree_nut");
  });
  await check("UI07", async (p) => {
    await say(p, "Desserts");
    await click(p, "Add Rasmalai");
    await btn(p, "Cart 1").waitFor();
    await say(p, "I have a dairy allergy");
    await click(p, "Cart 1");
    await shot(p, "warning");
    await expect(btn(p, "Review order")).toBeDisabled();
    expect(await total(p)).toBe(105);
    await click(p, "Decrease Rasmalai");
    await expect(p.getByRole("dialog")).toContainText("empty");
  });
  await check("UI08", async (p) => {
    await p.evaluate(() =>
      Object.defineProperty(window, "SpeechRecognition", {
        value: class {
          start() {
            this.onerror({ error: "not-allowed" });
            this.onend();
          }
        },
      }),
    );
    await click(p, "Voice input");
    await expect(p.getByRole("alert")).toContainText("permission");
  });
  await check("UI09", async (p) => {
    const actions = [];
    p.on("request", (request) => {
      if (request.url().endsWith("/api/chat"))
        actions.push({
          key: request.headers()["idempotency-key"],
          body: request.postData(),
        });
    });
    await p.route("**/api/chat", (route) => route.abort(), { times: 1 });
    await field(p).fill("4 + 8");
    await click(p, "Send");
    await p.getByRole("alert").first().waitFor();
    await field(p).fill("4 + 8");
    await click(p, "Send");
    await expect(p.locator(".answer")).toContainText("4 + 8 = 12");
    expect(actions).toHaveLength(2);
    expect(actions[0].key).toBeTruthy();
    expect(actions[1]).toEqual(actions[0]);
    expect(await total(p)).toBe(0);
  });
  await check("UI10", async (p) => {
    await say(p, "Add Special Pani Puri");
    await click(p, "Cart 1");
    await expect(btn(p, "Review order")).toBeEnabled();
    // Wait for the dialog's initial focus/reconcile fetch to complete before simulating an external write.
    await p.waitForTimeout(250);
    // Simulate a separate client without a broadcast channel.
    const { items, revision } = await (
      await p.request.get(base + "/api/cart")
    ).json();
    const edited = await p.request.put(base + "/api/cart", {
      data: { items: [{ dish_id: items[0].id, quantity: 2 }], revision },
    });
    expect(edited.status()).toBe(200);
    await click(p, "Add Special Pani Puri");
    await expect(p.getByRole("alert")).toContainText("₹230");
    await click(p, "Close");
    await click(p, "Cart 2");
    await expect(p.getByRole("dialog")).toContainText("Total ₹230");
    await shot(p, "stale-cart");
    expect(await total(p)).toBe(230);
  });
  await check(
    "UI11",
    async (p) => {
      // Test manual confirmation flow with Auto-order switched OFF
      const sw = p.getByRole("switch", { name: /Auto-order: ON/i });
      if ((await sw.count()) > 0) await sw.click();
      await say(p, "Add Regular Pani Puri");
      await click(p, "Cart 1");
      await click(p, "Review order");
      let submissions = 0;
      await p.route("**/api/orders", async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        submissions++;
        const res = await route.fetch();
        expect(res.status()).toBe(201);
        await route.abort();
      });
      await click(p, "Confirm demo order · ₹92");
      await expect(p.getByRole("dialog")).toContainText(/PLACED|ACCEPTED/);
      await expect(btn(p, "Cart 0")).toBeVisible();
      await shot(p, "lost-order-response");
      await click(p, "Close");
      const order = (await (await p.request.get(base + "/api/orders")).json())
        .orders[0];
      const r = await say(p, "Cancel my order");
      expect(r.text).toContain(order.order_id.slice(0, 8));
      await expect(p.getByRole("dialog")).toContainText(
        order.order_id.slice(0, 8),
      );
      await shot(p, "cancel-path");
      p.once("dialog", (d) => d.dismiss());
      await click(p, "Cancel order");
      expect(submissions).toBe(1);
      expect(
        (await (await p.request.get(base + "/api/orders")).json()).orders[0]
          .status,
      ).not.toBe("CANCELLED");
      expect(await total(p)).toBe(0);
    },
    1,
  );
  await check("UI12", async (p, ctx) => {
    const b = await open(ctx);
    const held = Promise.withResolvers(),
      seen = Promise.withResolvers();
    await p.route(
      "**/api/restaurants",
      async (route) => {
        const response = await route.fetch();
        seen.resolve();
        await held.promise;
        await route.fulfill({ response }).catch(() => {});
      },
      { times: 1 },
    );
    await click(p, "Explore");
    await seen.promise;
    await say(b, "I have a dairy allergy");
    await expect(btn(p, "Add Veg Burger")).toBeEnabled();
    held.resolve();
    await shot(p, "late-menu");
    await expect(btn(p, "Add Rasmalai")).toHaveCount(0);
    expect(await total(p)).toBe(0);
  });
  await check("UI13", async (p, ctx) => {
    await say(p, "Add Regular Pani Puri");
    const b = await open(ctx);
    await click(p, "Cart 1");
    const held = Promise.withResolvers(),
      seen = Promise.withResolvers();
    await p.route(
      "**/api/orders/preview",
      async (route) => {
        const response = await route.fetch();
        seen.resolve();
        await held.promise;
        await route.fulfill({ response }).catch(() => {});
      },
      { times: 1 },
    );
    await click(p, "Review order");
    await seen.promise;
    await say(b, "Add Regular Pani Puri");
    await expect(p.getByRole("dialog")).toContainText("Total ₹184");
    held.resolve();
    await expect(btn(p, "Review order")).toBeEnabled();
    await shot(p, "late-review");
    await expect(btn(p, "Confirm demo order · ₹184")).toHaveCount(0);
    expect(await total(p)).toBe(184);
  });
} finally {
  await browser.close();
}
