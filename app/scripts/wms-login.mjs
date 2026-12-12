// WMS 登录维护：打开有头 Chrome，用 WMS 账号登录一次，登录态保存到本地 profile
// 用法：cd app && node scripts/wms-login.mjs
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { chromium } from "playwright-core";

const appRoot = path.resolve(import.meta.dirname, "..");
const profileDir = process.env.WMS_PROFILE
  ? path.resolve(process.env.WMS_PROFILE)
  : path.join(appRoot, "data", "wms-profile");
const startUrl = process.env.WMS_START_URL || "https://wms.xlwms.com/stock/sku";

fs.mkdirSync(profileDir, { recursive: true });
console.log(`打开有头浏览器，登录态将保存到：${profileDir}`);

const context = await chromium.launchPersistentContext(profileDir, {
  channel: "chrome",
  headless: false,
  viewport: { width: 1680, height: 1000 },
  locale: "zh-CN",
  acceptDownloads: true,
});
const page = context.pages()[0] || (await context.newPage());
await page.goto(startUrl, { waitUntil: "domcontentloaded", timeout: 60_000 }).catch(() => {});

console.log("");
console.log("请在弹出的 Chrome 窗口中登录 WMS 账号。");
console.log("登录完成、能看到「产品库存」页面后，回到这里按回车保存并退出。");
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
await rl.question("");
rl.close();

await context.close();
console.log("登录态已保存。现在可以重新运行任务。");
