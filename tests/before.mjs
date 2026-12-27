import { chromium } from "playwright";
const b = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
for (let width of [1440, 390]) {
  const p = await b.newPage({
    ignoreHTTPSErrors: true,
    viewport: { width, height: 900 },
  });
  await p.goto("https://twiggy-genie-954fb.earlyleaf8192.chatgpt.site/");
  await p.waitForTimeout(2500);
  console.log((await p.locator("body").innerText()).slice(0, 160));
  await p.screenshot({ path: "evidence/before" + width + ".png" });
}
await b.close();
