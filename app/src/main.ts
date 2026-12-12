// CLI 入口：npm start（node src/main.ts）
// --reset：清空数据库并重新种子（保留 sessions / artifacts 时更接近真实使用）
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.ts";
import { createHeartbeat } from "./app.ts";

const cfg = loadConfig();
const reset = process.argv.includes("--reset");

if (reset) {
  const dbFile = path.join(cfg.dataDir, "heartbeat.db");
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      fs.rmSync(dbFile + suffix, { force: true });
    } catch {
      /* ignore */
    }
  }
  console.log("[heartbeat] --reset：数据库已清空，将重新写入示例任务");
}

const app = await createHeartbeat();
const port = await app.start();
const base = `http://${cfg.host}:${port}`;

console.log(`
  定时任务服务已启动
  控制台   ${base}
  数据目录 ${cfg.dataDir}
  并发     ${cfg.concurrency}
  时区     ${cfg.timezone}
  任务注册 ${app.seedCreated > 0 ? `新增 ${app.seedCreated} 项` : "已存在"}
`);

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  console.log(`\n[heartbeat] 收到 ${signal}，正在停止…`);
  await app.stop();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (err) => console.error("[heartbeat] unhandledRejection:", err));
