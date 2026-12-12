// 应用装配：DB + 调度器 + Worker + HTTP（单进程 Mac Lite）
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { AppConfig } from "./types.ts";
import { loadConfig, loadSecrets } from "./config.ts";
import { Db } from "./db.ts";
import { BrowserManager } from "./browser.ts";
import { Scheduler } from "./scheduler.ts";
import { Runner } from "./runner.ts";
import { seedFromFile, syncTasks } from "./seed.ts";
import { handleRequest } from "./api.ts";
import { runRetention } from "./retention.ts";

export interface HeartbeatApp {
  cfg: AppConfig;
  db: Db;
  browser: BrowserManager;
  runner: Runner;
  scheduler: Scheduler;
  seedCreated: number;
  start(): Promise<number>;
  stop(): Promise<void>;
}

function ensureDirs(cfg: AppConfig): void {
  for (const sub of ["", "artifacts", "tmp", "sessions", "logs"]) {
    fs.mkdirSync(path.join(cfg.dataDir, sub), { recursive: true });
  }
}

export async function createHeartbeat(overrides: Partial<AppConfig> = {}): Promise<HeartbeatApp> {
  const cfg: AppConfig = { ...loadConfig(), ...overrides };
  if (overrides.dataDir) cfg.dataDir = path.resolve(overrides.dataDir);
  ensureDirs(cfg);

  const db = new Db(path.join(cfg.dataDir, "heartbeat.db"));
  const seedCreated = seedFromFile(db, cfg) + syncTasks(db, cfg);
  const secrets = loadSecrets(cfg);
  const browser = new BrowserManager(cfg);
  const scheduler = new Scheduler(db, cfg);
  const runner = new Runner(db, cfg, browser, secrets);

  let port = 0;
  const server = http.createServer((req, res) => {
    void handleRequest(req, res, { db, cfg, scheduler, runner });
  });

  const retentionTimer = setInterval(() => {
    try {
      const cleaned = runRetention(db, cfg);
      if (cleaned.artifacts || cleaned.tmp) {
        console.log(`[retention] 清理产物 ${cleaned.artifacts} 个 / 临时目录 ${cleaned.tmp} 个`);
      }
    } catch (err) {
      console.warn("[retention] 失败：", (err as Error).message);
    }
  }, 6 * 3_600_000);
  retentionTimer.unref?.();

  const app: HeartbeatApp = {
    cfg, db, browser, runner, scheduler, seedCreated,
    async start() {
      scheduler.start();
      runner.start();
      try {
        runRetention(db, cfg);
      } catch {
        /* ignore */
      }
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(cfg.port, cfg.host, () => {
          port = (server.address() as AddressInfo).port;
          resolve();
        });
      });
      return port;
    },
    async stop() {
      scheduler.stop();
      await runner.stop();
      clearInterval(retentionTimer);
      await new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      });
      await browser.close();
      db.close();
    },
  };
  return app;
}
