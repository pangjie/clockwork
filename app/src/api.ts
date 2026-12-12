// HTTP API + 静态页面：任务（开关 / 定时方式）、运行、通知、导出文件
import fs from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AppConfig } from "./types.ts";
import type { Db } from "./db.ts";
import type { Scheduler } from "./scheduler.ts";
import type { Runner } from "./runner.ts";
import { displayLocal, iso, nowMs, cronNext, nextOccurrence, parseEvery, parseIso } from "./time.ts";
import { formatScheduleRule } from "./schedule-format.ts";
import { handleDemo, demoIndexHtml } from "./demo.ts";

const PUBLIC_DIR = path.resolve(import.meta.dirname, "..", "public");
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

export interface ApiDeps {
  db: Db;
  cfg: AppConfig;
  scheduler: Scheduler;
  runner: Runner;
}

function sendJson(res: ServerResponse, status: number, data: any): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 2_000_000) reject(new Error("body too large"));
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function lastRun(db: Db, scheduleId: string): any {
  const row = db.db
    .prepare("SELECT * FROM runs WHERE schedule_id = ? ORDER BY created_at DESC LIMIT 1")
    .get(scheduleId) as any;
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    attempt_count: row.attempt_count,
    created_at: row.created_at,
    started_at: row.started_at,
    finished_at: row.finished_at,
    duration_ms:
      row.started_at && row.finished_at ? Date.parse(row.finished_at) - Date.parse(row.started_at) : null,
    error: row.error_message,
  };
}

function taskView(db: Db, cfg: AppConfig, row: any): any {
  const schedule = db.getSchedule(row.id)!;
  const last = lastRun(db, row.id);
  return {
    id: row.id,
    task_key: row.workflow_key,
    name: row.workflow_name,
    enabled: Boolean(row.enabled),
    kind: row.kind,
    expression: row.expression,
    every: row.every,
    timezone: row.timezone,
    rule: formatScheduleRule(schedule),
    next_run_at: row.next_run_at,
    next_run_display: displayLocal(row.next_run_at, row.timezone),
    last_run: last
      ? { ...last, display: displayLocal(last.started_at || last.created_at, row.timezone) }
      : null,
    active: db.activeRunCount(row.id),
    max_attempts: JSON.parse(row.retry_json || "{}").maxAttempts ?? 2,
    misfire: row.misfire,
    overlap: row.overlap,
    jitter_s: row.jitter_s,
  };
}

async function updateSchedule(req: IncomingMessage, res: ServerResponse, deps: ApiDeps, id: string): Promise<void> {
  const { db, cfg } = deps;
  const schedule = db.getSchedule(id);
  if (!schedule) {
    sendJson(res, 404, { ok: false, message: "日程不存在" });
    return;
  }
  let body: any = {};
  try {
    body = JSON.parse((await readBody(req)) || "{}");
  } catch {
    sendJson(res, 400, { ok: false, message: "请求体不是合法 JSON" });
    return;
  }

  const kind = (body.kind || schedule.kind) as "cron" | "interval";
  const timezone = String(body.timezone || schedule.timezone);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format();
  } catch {
    sendJson(res, 400, { ok: false, message: `无效时区：${timezone}` });
    return;
  }

  let expression = body.expression !== undefined ? String(body.expression).trim() : schedule.expression;
  let every = body.every !== undefined ? String(body.every).trim() : schedule.every;
  let anchor = schedule.anchor_at;

  if (kind === "cron") {
    if (!expression) {
      sendJson(res, 400, { ok: false, message: "cron 日程缺少表达式" });
      return;
    }
    try {
      cronNext(expression, Date.now(), timezone);
    } catch {
      sendJson(res, 400, { ok: false, message: `cron 表达式无效：${expression}` });
      return;
    }
    every = null;
  } else {
    if (!every) {
      sendJson(res, 400, { ok: false, message: "固定频率缺少间隔" });
      return;
    }
    try {
      parseEvery(every);
    } catch (err) {
      sendJson(res, 400, { ok: false, message: (err as Error).message });
      return;
    }
    expression = null;
    anchor = iso(Date.now()); // 修改频率后从当下重新锚定
  }

  const enabled = body.enabled === undefined ? Boolean(schedule.enabled) : Boolean(body.enabled);

  // 最大尝试次数（含首次），默认 2；只影响之后新建的运行
  let retry = JSON.parse(schedule.retry_json || "{}");
  if (body.maxAttempts !== undefined) {
    const maxAttempts = Number(body.maxAttempts);
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
      sendJson(res, 400, { ok: false, message: "最大尝试次数必须是 1–10 的整数" });
      return;
    }
    retry = { ...retry, maxAttempts };
  }

  const config = {
    kind,
    expression: expression || undefined,
    every: every || undefined,
    anchor: anchor || undefined,
    timezone,
    misfire: schedule.misfire,
    catchupWindowSeconds: schedule.catchup_window_s,
    overlap: schedule.overlap,
    jitterSeconds: schedule.jitter_s,
    timeoutSeconds: schedule.timeout_s,
    retry,
  };
  const next = enabled ? nextOccurrence(config as any, nowMs(), timezone) : parseIso(schedule.next_run_at);

  db.tx(() => {
    db.updateSchedule(id, {
      kind,
      expression: expression || null,
      every: every || null,
      anchor_at: anchor,
      timezone,
      enabled: enabled ? 1 : 0,
      next_run_at: iso(next),
      retry_json: JSON.stringify(retry),
    });
    db.db.prepare("UPDATE workflows SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, schedule.workflow_id);
  });

  const row = db.listSchedulesWithWorkflow().find((r: any) => r.id === id);
  sendJson(res, 200, { ok: true, task: row ? taskView(db, cfg, row) : null });
}

async function handleApi(req: IncomingMessage, res: ServerResponse, deps: ApiDeps): Promise<boolean> {
  const url = new URL(req.url || "/", "http://localhost");
  const p = url.pathname;
  if (!p.startsWith("/api/")) return false;
  const { db, cfg, scheduler, runner } = deps;
  const method = req.method || "GET";

  if (p === "/api/status" && method === "GET") {
    const stats = db.stats();
    const schedules = db.listSchedulesWithWorkflow().filter((s: any) => s.enabled);
    const upcoming = schedules.sort((a: any, b: any) => (a.next_run_at < b.next_run_at ? -1 : 1))[0];
    sendJson(res, 200, {
      now: iso(nowMs()),
      timezone: cfg.timezone,
      concurrency: cfg.concurrency,
      active: runner.activeCount,
      stats,
      unread: db.unreadNotifications(),
      next_run: upcoming
        ? { name: upcoming.workflow_name, display: displayLocal(upcoming.next_run_at, upcoming.timezone) }
        : null,
    });
    return true;
  }

  if (p === "/api/tasks" && method === "GET") {
    const rows = db.listSchedulesWithWorkflow();
    sendJson(res, 200, { tasks: rows.map((r) => taskView(db, cfg, r)) });
    return true;
  }

  const scheduleMatch = /^\/api\/schedules\/([^/]+)(?:\/(pause|resume|run-now))?$/.exec(p);
  if (scheduleMatch) {
    const [, id, action] = scheduleMatch;
    if (!action && method === "PUT") {
      await updateSchedule(req, res, deps, id);
      return true;
    }
    if (action === "run-now" && method === "POST") {
      try {
        const run = scheduler.runNow(id);
        sendJson(res, 200, { ok: true, run_id: run.id });
      } catch (err) {
        sendJson(res, 400, { ok: false, message: (err as Error).message });
      }
      return true;
    }
    if ((action === "pause" || action === "resume") && method === "POST") {
      if (action === "pause") scheduler.pause(id);
      else scheduler.resume(id);
      sendJson(res, 200, { ok: true });
      return true;
    }
  }

  if (p === "/api/runs" && method === "GET") {
    const limit = Math.min(Number(url.searchParams.get("limit") || 30), 200);
    const status = url.searchParams.get("status") || undefined;
    const runs = db.listRuns(limit, status);
    sendJson(res, 200, {
      runs: runs.map((r) => ({
        ...r,
        created_display: displayLocal(r.created_at, cfg.timezone),
        occurrence_display: displayLocal(r.occurrence_at, cfg.timezone),
        duration_ms:
          r.started_at && r.finished_at ? Date.parse(r.finished_at) - Date.parse(r.started_at) : null,
      })),
    });
    return true;
  }

  const runMatch = /^\/api\/runs\/([^/]+)(?:\/(retry|cancel|resume))?$/.exec(p);
  if (runMatch) {
    const [, id, action] = runMatch;
    const run = db.getRun(id);
    if (!run) {
      sendJson(res, 404, { ok: false, message: "运行不存在" });
      return true;
    }
    if (!action && method === "GET") {
      const wf = db.getWorkflow(run.workflow_id);
      sendJson(res, 200, {
        run: {
          ...run,
          created_display: displayLocal(run.created_at, cfg.timezone),
          occurrence_display: displayLocal(run.occurrence_at, cfg.timezone),
          workflow_name: wf?.name,
          workflow_key: wf?.key,
        },
        events: db.listEvents(id).map((e) => ({
          ...e,
          display: displayLocal(e.at, cfg.timezone),
          data: e.data_json ? JSON.parse(e.data_json) : null,
        })),
        artifacts: db.listArtifactsByRun(id).map((a) => ({
          ...a,
          display: displayLocal(a.created_at, cfg.timezone),
          size_display:
            a.size_bytes > 1024 * 1024
              ? `${(a.size_bytes / 1024 / 1024).toFixed(1)} MB`
              : `${(a.size_bytes / 1024).toFixed(1)} KB`,
        })),
      });
      return true;
    }
    if (action && method === "POST") {
      if (action === "cancel") {
        sendJson(res, 200, { ok: await runner.cancel(id) });
      } else if (action === "resume") {
        sendJson(res, 200, { ok: runner.resumeHuman(id) });
      } else {
        const schedule = db.getSchedule(run.schedule_id);
        if (!schedule) {
          sendJson(res, 400, { ok: false, message: "原日程不存在" });
          return true;
        }
        const newRun = scheduler.runNow(schedule.id);
        sendJson(res, 200, { ok: true, run_id: newRun.id });
      }
      return true;
    }
  }

  if (p === "/api/notifications" && method === "GET") {
    sendJson(res, 200, {
      notifications: db.listNotifications(30).map((n) => ({
        ...n,
        display: displayLocal(n.created_at, cfg.timezone),
      })),
      unread: db.unreadNotifications(),
    });
    return true;
  }
  if (p === "/api/notifications/read-all" && method === "POST") {
    db.markAllNotificationsRead();
    sendJson(res, 200, { ok: true });
    return true;
  }
  const noteMatch = /^\/api\/notifications\/(\d+)\/read$/.exec(p);
  if (noteMatch && method === "POST") {
    db.markNotificationRead(Number(noteMatch[1]));
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (p === "/api/artifacts" && method === "GET") {
    const limit = Math.min(Number(url.searchParams.get("limit") || 30), 100);
    sendJson(res, 200, {
      artifacts: db.listArtifacts(limit).map((a) => ({
        ...a,
        display: displayLocal(a.created_at, cfg.timezone),
        size_display:
          a.size_bytes > 1024 * 1024
            ? `${(a.size_bytes / 1024 / 1024).toFixed(1)} MB`
            : `${(a.size_bytes / 1024).toFixed(1)} KB`,
      })),
    });
    return true;
  }
  const artMatch = /^\/api\/artifacts\/([^/]+)\/download$/.exec(p);
  if (artMatch && method === "GET") {
    const art = db.getArtifact(artMatch[1]);
    if (!art || art.deleted_at || !fs.existsSync(art.path)) {
      sendJson(res, 404, { ok: false, message: "文件不存在或已被清理" });
      return true;
    }
    const resolved = path.resolve(art.path);
    const allowed = [path.resolve(cfg.dataDir)].some(
      (root) => resolved === root || resolved.startsWith(root + path.sep),
    );
    if (!allowed) {
      sendJson(res, 403, { ok: false, message: "文件路径不在允许的目录内" });
      return true;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(art.name)] || "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(art.name)}`,
    });
    fs.createReadStream(art.path).pipe(res);
    return true;
  }

  if (p === "/api/skips" && method === "GET") {
    sendJson(res, 200, { skips: db.recentSkips(30) });
    return true;
  }

  sendJson(res, 404, { ok: false, message: "未知 API" });
  return true;
}

function serveStatic(urlPath: string, res: ServerResponse): boolean {
  let rel = decodeURIComponent(urlPath);
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = path.resolve(PUBLIC_DIR, "." + rel);
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    return false;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
  return true;
}

export async function handleRequest(req: IncomingMessage, res: ServerResponse, deps: ApiDeps): Promise<void> {
  try {
    if (await handleDemo(req, res, deps.db, demoIndexHtml)) return;
    if (await handleApi(req, res, deps)) return;
    const url = new URL(req.url || "/", "http://localhost");
    if (serveStatic(url.pathname, res)) return;
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  } catch (err) {
    console.error("[http]", err);
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, message: (err as Error).message }));
    }
  }
}
