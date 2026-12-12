// 浏览器管理：Playwright 驱动系统 Chrome（无需下载 Chromium），有头 / 无头共用一套代码
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import type { Browser, BrowserContext } from "playwright-core";
import type { AppConfig, SiteConfig } from "./types.ts";

export class BrowserManager {
  private browser: Browser | null = null;
  private cfg: AppConfig;
  constructor(cfg: AppConfig) {
    this.cfg = cfg;
  }

  async ensure(headless?: boolean): Promise<Browser> {
    if (this.browser && this.browser.isConnected()) return this.browser;
    this.browser = await chromium.launch({
      channel: this.cfg.browser.channel, // 使用系统安装的 Google Chrome
      headless: headless ?? this.cfg.browser.headless,
      args: ["--disable-dev-shm-usage"],
    });
    return this.browser;
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close().catch(() => {});
      this.browser = null;
    }
  }

  /**
   * 打开带登录态的持久化 Chrome profile（WMS 用）。
   * 同一个 profile 同时只允许一个任务使用，通过文件锁串行化。
   */
  async openPersistent(
    profileDir: string,
    opts: { headless?: boolean } = {},
  ): Promise<{ context: BrowserContext; release: () => void }> {
    fs.mkdirSync(profileDir, { recursive: true });
    const release = acquireProfileLock(profileDir);
    try {
      const context = await chromium.launchPersistentContext(profileDir, {
        channel: this.cfg.browser.channel,
        headless: opts.headless ?? this.cfg.browser.headless,
        viewport: this.cfg.browser.viewport,
        locale: this.cfg.browser.locale,
        acceptDownloads: true,
        args: ["--disable-dev-shm-usage"],
      });
      return { context, release };
    } catch (err) {
      release();
      throw err;
    }
  }
}

/** 基于 lock 文件的独占锁：崩溃遗留的锁超过 30 分钟自动视为失效 */
export function acquireProfileLock(profileDir: string): () => void {
  const lockFile = path.join(path.dirname(profileDir), `.${path.basename(profileDir)}.lock`);
  const staleMs = 30 * 60_000;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(lockFile, "wx", 0o600);
      fs.writeFileSync(fd, `${process.pid} ${Date.now()}`);
      fs.closeSync(fd);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        try {
          const [pid] = fs.readFileSync(lockFile, "utf8").split(" ");
          if (Number(pid) === process.pid) fs.rmSync(lockFile, { force: true });
        } catch {
          /* 已被其他进程清理 */
        }
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      let stale = false;
      try {
        const stat = fs.statSync(lockFile);
        const [pid] = fs.readFileSync(lockFile, "utf8").split(" ");
        let alive = true;
        try {
          if (pid) process.kill(Number(pid), 0);
        } catch {
          alive = false;
        }
        stale = !alive || Date.now() - stat.mtimeMs > staleMs;
      } catch {
        stale = true;
      }
      if (stale) {
        fs.rmSync(lockFile, { force: true });
        continue;
      }
      throw new Error("WMS 浏览器登录会话正在被另一个运行占用，请稍后重试");
    }
  }
  throw new Error("无法获取 WMS 浏览器登录锁");
}

export function sessionPath(config: AppConfig, site: SiteConfig): string {
  return path.join(config.dataDir, "sessions", site.login.sessionFile);
}

/** 加密 / 权限交给文件系统：会话文件 600，且不进入 git */
export async function saveSession(config: AppConfig, site: SiteConfig, state: any): Promise<void> {
  const target = sessionPath(config, site);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600 });
  fs.renameSync(tmp, target);
}

export function hasSession(config: AppConfig, site: SiteConfig): boolean {
  return fs.existsSync(sessionPath(config, site));
}
