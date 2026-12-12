// 单次运行的上下文：浏览器会话、变量、产物、外部操作账本、通知
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { BrowserContext, Page } from "playwright-core";
import type { AppConfig, ArtifactRow, RunRow, ScheduleRow, Secrets, SiteConfig, WindowInfo, WorkflowRow } from "./types.ts";
import type { Db } from "./db.ts";
import { newId } from "./db.ts";
import { BrowserManager, hasSession, saveSession, sessionPath } from "./browser.ts";
import { ExternalOps } from "./external-ops.ts";
import { iso } from "./time.ts";

export class RunAborted extends Error {
  reason: "canceled" | "timeout";
  constructor(reason: "canceled" | "timeout") {
    super(reason === "timeout" ? "运行超时" : "运行被取消");
    this.reason = reason;
  }
}
export class StepError extends Error {
  retryable: boolean;
  constructor(message: string, retryable = false) {
    super(message);
    this.retryable = retryable;
  }
}
export class AuthError extends Error {}

interface SiteSession {
  siteName: string;
  site: SiteConfig;
  context: BrowserContext;
  page: Page;
}

export class RunContext {
  vars: Record<string, string> = {};
  artifactPaths: Record<string, string> = {};
  artifacts: ArtifactRow[] = [];
  skipRest = false;
  sessions: SiteSession[] = [];
  persistent: Array<{ context: BrowserContext; release: () => void }> = [];
  activePage?: Page;
  tmpDir: string;
  artifactDir: string;
  aborted: "canceled" | "timeout" | null = null;
  private closed = false;

  deps: {
    db: Db;
    config: AppConfig;
    browser: BrowserManager;
    secrets: Secrets;
  };
  run: RunRow;
  workflow: WorkflowRow;
  schedule: ScheduleRow;
  window: WindowInfo;
  externalOps: ExternalOps;
  timezone: string;

  constructor(
    deps: {
      db: Db;
      config: AppConfig;
      browser: BrowserManager;
      secrets: Secrets;
    },
    run: RunRow,
    workflow: WorkflowRow,
    schedule: ScheduleRow,
    window: WindowInfo,
    externalOps: ExternalOps,
    timezone: string,
  ) {
    this.deps = deps;
    this.run = run;
    this.workflow = workflow;
    this.schedule = schedule;
    this.window = window;
    this.externalOps = externalOps;
    this.timezone = timezone;
    this.tmpDir = path.join(deps.config.dataDir, "tmp", run.id);
    this.artifactDir = path.join(deps.config.dataDir, "artifacts", run.id);
    fs.mkdirSync(this.tmpDir, { recursive: true });
    fs.mkdirSync(this.artifactDir, { recursive: true });
  }

  get db(): Db {
    return this.deps.db;
  }
  get config(): AppConfig {
    return this.deps.config;
  }

  log(type: string, message: string, data?: any): void {
    this.db.addEvent(this.run.id, type, message, data);
  }

  abort(reason: "canceled" | "timeout"): void {
    this.aborted = reason;
  }
  checkAbort(): void {
    if (this.aborted) throw new RunAborted(this.aborted);
  }

  /** 模板渲染：window / occurrence / vars / params / artifacts / site / workflow */
  render(template: string): string {
    return String(template).replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_m, key: string) => {
      const val = this.lookup(key);
      if (val === undefined || val === null) throw new StepError(`模板变量未定义：${key}`, false);
      return String(val);
    });
  }

  private lookup(key: string): string | undefined {
    if (key === "window.date") return this.window.date;
    if (key === "window.stamp") return this.window.stamp;
    if (key === "window.occurrenceAt") return this.window.occurrenceAt;
    if (key === "occurrence") return this.run.occurrence_at;
    if (key === "run.id") return this.run.id;
    if (key === "workflow.key") return this.workflow.key;
    if (key === "workflow.name") return this.workflow.name;
    if (key.startsWith("vars.")) return this.vars[key.slice(5)];
    if (key.startsWith("artifacts.")) {
      const p = this.artifactPaths[key.slice(10)];
      if (!p) throw new StepError(`产物未找到：${key}`, false);
      return p;
    }
    if (key.startsWith("params.")) {
      const params = JSON.parse(this.workflow.params_json || "{}");
      const v = params[key.slice(7)];
      return v === undefined ? undefined : String(v);
    }
    if (key.startsWith("site.")) {
      const [, siteName, field] = key.split(".");
      const site = this.config.sites[siteName];
      if (!site) return undefined;
      if (field === "baseUrl") return site.baseUrl.replace(/\/$/, "");
      return undefined;
    }
    return undefined;
  }

  async openSite(siteName: string): Promise<Page> {
    const existing = this.sessions.find((s) => s.siteName === siteName);
    if (existing) {
      this.activePage = existing.page;
      return existing.page;
    }
    const site = this.config.sites[siteName];
    if (!site) throw new StepError(`未配置站点：${siteName}（config/config.json → sites）`, false);

    const browser = await this.deps.browser.ensure(this.workflow.browser_json
      ? JSON.parse(this.workflow.browser_json || "{}").headless
      : undefined);
    const stateFile = sessionPath(this.config, site);
    const context = await browser.newContext({
      storageState: hasSession(this.config, site) ? stateFile : undefined,
      viewport: this.config.browser.viewport,
      locale: this.config.browser.locale,
      timezoneId: this.timezone,
      acceptDownloads: true,
    });
    await context.tracing.start({ screenshots: true, snapshots: true });
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    this.sessions.push({ siteName, site, context, page });
    this.activePage = page;
    return page;
  }

  /** 打开带登录态的持久化 Chrome profile（WMS）；同一 profile 串行独占 */
  async openPersistentProfile(profileDir: string): Promise<Page> {
    const handle = await this.deps.browser.openPersistent(profileDir, {
      headless: this.config.browser.headless,
    });
    const context = handle.context;
    const page = context.pages()[0] ?? (await context.newPage());
    page.setDefaultTimeout(30_000);
    this.persistent.push({ context, release: handle.release });
    this.activePage = page;
    this.log("profile", `已加载持久化浏览器会话：${profileDir}`, { profileDir });
    return page;
  }

  pageFor(siteName: string): Page {
    const s = this.sessions.find((x) => x.siteName === siteName);
    if (!s) throw new StepError(`站点会话不存在：${siteName}`, false);
    return s.page;
  }

  get page(): Page {
    if (!this.activePage) throw new StepError("当前没有打开的页面（先执行 login / goto）", false);
    return this.activePage;
  }

  /** 记录产物：retain=true 时写入 artifacts 表并按保留期清理；false 则只在运行期可用 */
  recordFile(kind: string, filePath: string, opts: { name?: string; retain?: boolean } = {}): ArtifactRow | undefined {
    const stat = fs.statSync(filePath);
    const buf = fs.readFileSync(filePath);
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    const name = opts.name || path.basename(filePath);
    if (!opts.retain) {
      this.artifactPaths[name] = filePath;
      return undefined;
    }
    const retentionDays = Number(this.workflow.retention_days || 30);
    const retentionUntil = retentionDays > 0
      ? iso(Date.now() + retentionDays * 86_400_000)
      : null;
    const row: ArtifactRow = {
      id: newId("art_"),
      run_id: this.run.id,
      kind,
      name,
      path: filePath,
      size_bytes: stat.size,
      sha256,
      retention_until: retentionUntil,
      deleted_at: null,
      created_at: iso(Date.now()),
    };
    this.db.addArtifact(row);
    this.artifactPaths[name] = filePath;
    this.artifacts.push(row);
    this.log("artifact", `产物已归档：${name}（${(stat.size / 1024).toFixed(1)} KB，保留 ${retentionDays} 天）`, {
      name, size: stat.size, sha256, retentionDays,
    });
    return row;
  }

  /** 永久产物：写到固定目录的文件（不参与 30 天自动清理） */
  recordPermanentArtifact(kind: string, filePath: string, name: string): ArtifactRow {
    const stat = fs.statSync(filePath);
    const sha256 = crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
    const row: ArtifactRow = {
      id: newId("art_"),
      run_id: this.run.id,
      kind,
      name,
      path: filePath,
      size_bytes: stat.size,
      sha256,
      retention_until: null,
      deleted_at: null,
      created_at: iso(Date.now()),
    };
    this.db.addArtifact(row);
    this.artifacts.push(row);
    this.log("artifact", `已保存文件：${filePath}（${(stat.size / 1024).toFixed(1)} KB）`, {
      path: filePath,
      size: stat.size,
      sha256,
    });
    return row;
  }

  notify(level: "info" | "warn" | "error", title: string, body: string): void {
    this.db.addNotification(level, title, body, this.run.id);
  }

  async captureFailure(): Promise<string | null> {
    if (!this.activePage) return null;
    try {
      const file = path.join(this.artifactDir, `failure-${Date.now()}.png`);
      await this.activePage.screenshot({ path: file, fullPage: false });
      this.recordFile("screenshot", file, { name: `失败截图-${path.basename(file)}`, retain: true });
      return file;
    } catch {
      return null;
    }
  }

  /** 结束运行：先保存会话（600 权限），失败时保留 trace，最后关闭 context */
  async close(failed: boolean): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    for (const s of this.sessions) {
      try {
        const state = await s.context.storageState();
        await saveSession(this.config, s.site, state);
      } catch {
        /* ignore */
      }
      try {
        if (failed) {
          const trace = path.join(this.artifactDir, `trace-${s.siteName}.zip`);
          await s.context.tracing.stop({ path: trace });
          this.recordFile("trace", trace, { name: `trace-${s.siteName}.zip`, retain: true });
        } else {
          await s.context.tracing.stop();
        }
      } catch {
        /* ignore */
      }
      try {
        await s.context.close();
      } catch {
        /* ignore */
      }
    }
    this.sessions = [];
    for (const handle of this.persistent) {
      try {
        await handle.context.close();
      } catch {
        /* ignore */
      }
      try {
        handle.release();
      } catch {
        /* ignore */
      }
    }
    this.persistent = [];
    this.activePage = undefined;
    try {
      fs.rmSync(this.tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
