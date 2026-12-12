// 控制台截图：主界面 / 定时设置 / 运行详情（输出到 ../图样/）
import { chromium } from "playwright-core";

const base = process.env.HEARTBEAT_URL || "http://127.0.0.1:4173";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 1180 }, deviceScaleFactor: 2 });
await page.goto(base, { waitUntil: "networkidle" });
await page.waitForSelector(".task");
await page.waitForTimeout(600);
await page.screenshot({ path: "../图样/11-控制台界面.png", fullPage: true });
console.log("saved 11-控制台界面.png");

await page.locator('[data-action="edit"]').first().click();
await page.waitForSelector("#schedule-modal:not([hidden])");
await page.waitForTimeout(400);
await page.screenshot({ path: "../图样/13-定时设置.png" });
console.log("saved 13-定时设置.png");
await page.keyboard.press("Escape");
await page.waitForTimeout(400);

const detail = page.locator('#runs-table button[data-action="detail"]').first();
if (await detail.count()) {
  await detail.click();
  await page.waitForSelector("#run-modal:not([hidden])");
  await page.waitForTimeout(500);
  await page.screenshot({ path: "../图样/12-运行详情.png" });
  console.log("saved 12-运行详情.png");
}
await browser.close();
