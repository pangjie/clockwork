// SQLite 持久层：单文件数据库；调度器 / Worker 的所有状态都在这里
import { DatabaseSync } from "node:sqlite";
import type {
  ArtifactRow,
  NotificationRow,
  RunEventRow,
  RunRow,
  ScheduleRow,
  WorkflowRow,
} from "./types.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  recipe TEXT NOT NULL,
  steps_json TEXT NOT NULL,
  params_json TEXT NOT NULL DEFAULT '{}',
  window_mode TEXT NOT NULL DEFAULT 'current',
  retention_days INTEGER NOT NULL DEFAULT 30,
  delete_after_transfer INTEGER NOT NULL DEFAULT 0,
  browser_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL REFERENCES workflows(id),
  kind TEXT NOT NULL,
  expression TEXT,
  every TEXT,
  anchor_at TEXT,
  timezone TEXT NOT NULL,
  misfire TEXT NOT NULL DEFAULT 'run_once',
  catchup_window_s INTEGER NOT NULL DEFAULT 21600,
  overlap TEXT NOT NULL DEFAULT 'skip',
  jitter_s INTEGER NOT NULL DEFAULT 120,
  timeout_s INTEGER NOT NULL DEFAULT 900,
  retry_json TEXT NOT NULL DEFAULT '{"maxAttempts":2,"backoffSeconds":[60,300]}',
  enabled INTEGER NOT NULL DEFAULT 1,
  next_run_at TEXT NOT NULL,
  lease_until TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedules_due ON schedules(enabled, next_run_at);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  schedule_id TEXT NOT NULL REFERENCES schedules(id),
  workflow_id TEXT NOT NULL REFERENCES workflows(id),
  occurrence_at TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 2,
  not_before TEXT,
  started_at TEXT,
  finished_at TEXT,
  next_attempt_at TEXT,
  error_class TEXT,
  error_message TEXT,
  worker TEXT,
  lease_until TEXT,
  heartbeat_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_runs_schedule ON runs(schedule_id, created_at);
CREATE TABLE IF NOT EXISTS run_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id),
  at TEXT NOT NULL,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  data_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_run ON run_events(run_id, id);
CREATE TABLE IF NOT EXISTS artifacts (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES runs(id),
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL DEFAULT '',
  retention_until TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_artifacts_run ON artifacts(run_id);
CREATE TABLE IF NOT EXISTS schedule_skips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  schedule_id TEXT NOT NULL,
  occurrence_at TEXT NOT NULL,
  reason TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  run_id TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS external_operations (
  op_key TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  step TEXT NOT NULL,
  state TEXT NOT NULL,
  external_id TEXT,
  last_error TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS demo_import_batches (
  date TEXT PRIMARY KEY,
  rows INTEGER NOT NULL,
  filename TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export class Db {
  db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec("PRAGMA journal_mode=WAL;");
    this.db.exec("PRAGMA busy_timeout=5000;");
    this.db.exec("PRAGMA foreign_keys=ON;");
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const out = fn();
      this.db.exec("COMMIT;");
      return out;
    } catch (err) {
      try {
        this.db.exec("ROLLBACK;");
      } catch {
        /* ignore */
      }
      throw err;
    }
  }

  // ---------------- workflows / schedules ----------------
  insertWorkflow(row: WorkflowRow): void {
    this.db
      .prepare(
        `INSERT INTO workflows(id,key,name,recipe,steps_json,params_json,window_mode,retention_days,
          delete_after_transfer,browser_json,enabled,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        row.id, row.key, row.name, row.recipe, row.steps_json, row.params_json,
        row.window_mode, row.retention_days, row.delete_after_transfer, row.browser_json,
        row.enabled, row.created_at,
      );
  }

  updateWorkflow(key: string, patch: { steps_json?: string; params_json?: string; name?: string }): void {
    const wf = this.getWorkflowByKey(key);
    if (!wf) throw new Error(`workflow 不存在：${key}`);
    this.db
      .prepare(`UPDATE workflows SET name=?, steps_json=?, params_json=? WHERE id=?`)
      .run(
        patch.name ?? wf.name,
        patch.steps_json ?? wf.steps_json,
        patch.params_json ?? wf.params_json,
        wf.id,
      );
  }

  getWorkflow(id: string): WorkflowRow | undefined {
    return this.db.prepare("SELECT * FROM workflows WHERE id = ?").get(id) as WorkflowRow | undefined;
  }

  getWorkflowByKey(key: string): WorkflowRow | undefined {
    return this.db.prepare("SELECT * FROM workflows WHERE key = ?").get(key) as WorkflowRow | undefined;
  }

  listWorkflows(): WorkflowRow[] {
    return this.db.prepare("SELECT * FROM workflows ORDER BY created_at").all() as WorkflowRow[];
  }

  insertSchedule(row: ScheduleRow): void {
    this.db
      .prepare(
        `INSERT INTO schedules(id,workflow_id,kind,expression,every,anchor_at,timezone,misfire,
          catchup_window_s,overlap,jitter_s,timeout_s,retry_json,enabled,next_run_at,lease_until,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        row.id, row.workflow_id, row.kind, row.expression, row.every, row.anchor_at, row.timezone,
        row.misfire, row.catchup_window_s, row.overlap, row.jitter_s, row.timeout_s,
        row.retry_json, row.enabled, row.next_run_at, row.lease_until, row.created_at,
      );
  }

  getSchedule(id: string): ScheduleRow | undefined {
    return this.db.prepare("SELECT * FROM schedules WHERE id = ?").get(id) as ScheduleRow | undefined;
  }

  getScheduleByWorkflow(workflowId: string): ScheduleRow | undefined {
    return this.db
      .prepare("SELECT * FROM schedules WHERE workflow_id = ? ORDER BY created_at LIMIT 1")
      .get(workflowId) as ScheduleRow | undefined;
  }

  updateSchedule(
    id: string,
    patch: {
      kind?: string;
      expression?: string | null;
      every?: string | null;
      anchor_at?: string | null;
      timezone?: string;
      enabled?: number;
      next_run_at?: string;
      retry_json?: string;
    },
  ): void {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
    if (!entries.length) return;
    const sql = `UPDATE schedules SET ${entries.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ?`;
    this.db.prepare(sql).run(...entries.map(([, v]) => v as any), id);
  }

  listSchedules(): ScheduleRow[] {
    return this.db.prepare("SELECT * FROM schedules ORDER BY created_at").all() as ScheduleRow[];
  }

  listSchedulesWithWorkflow(): any[] {
    return this.db
      .prepare(
        `SELECT s.*, w.name AS workflow_name, w.key AS workflow_key, w.enabled AS workflow_enabled
         FROM schedules s JOIN workflows w ON w.id = s.workflow_id
         ORDER BY s.enabled DESC, s.next_run_at ASC`,
      )
      .all();
  }

  claimDueSchedules(nowIso: string): ScheduleRow[] {
    return this.tx(() => {
      const rows = this.db
        .prepare(
          `SELECT * FROM schedules
           WHERE enabled = 1 AND next_run_at <= ?
             AND (lease_until IS NULL OR lease_until < ?)
           ORDER BY next_run_at LIMIT 20`,
        )
        .all(nowIso, nowIso) as ScheduleRow[];
      const until = new Date(Date.parse(nowIso) + 30_000).toISOString();
      for (const r of rows) {
        this.db.prepare("UPDATE schedules SET lease_until = ? WHERE id = ?").run(until, r.id);
      }
      return rows;
    });
  }

  releaseScheduleLease(id: string): void {
    this.db.prepare("UPDATE schedules SET lease_until = NULL WHERE id = ?").run(id);
  }

  advanceNextRun(id: string, expected: string, next: string): boolean {
    const res = this.db
      .prepare("UPDATE schedules SET next_run_at = ?, lease_until = NULL WHERE id = ? AND next_run_at = ?")
      .run(next, id, expected);
    return Number(res.changes) === 1;
  }

  setScheduleEnabled(id: string, enabled: boolean): void {
    this.db.prepare("UPDATE schedules SET enabled = ? WHERE id = ?").run(enabled ? 1 : 0, id);
  }

  // ---------------- runs ----------------
  activeRunCount(scheduleId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS n FROM runs
         WHERE schedule_id = ? AND status IN ('queued','running','retrying','waiting_for_human')`,
      )
      .get(scheduleId) as { n: number };
    return Number(row.n);
  }

  activeRunIds(scheduleId: string): string[] {
    return (this.db
      .prepare(
        `SELECT id FROM runs
         WHERE schedule_id = ? AND status IN ('queued','running','retrying','waiting_for_human')`,
      )
      .all(scheduleId) as { id: string }[]).map((r) => r.id);
  }

  insertRunIfAbsent(row: {
    id: string;
    schedule_id: string;
    workflow_id: string;
    occurrence_at: string;
    idempotency_key: string;
    trigger: "schedule" | "manual";
    max_attempts: number;
    not_before: string | null;
    created_at: string;
    status?: string;
  }): RunRow | null {
    const res = this.db
      .prepare(
        `INSERT INTO runs(id,schedule_id,workflow_id,occurrence_at,idempotency_key,trigger,status,
          attempt_count,max_attempts,not_before,created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(idempotency_key) DO NOTHING`,
      )
      .run(
        row.id, row.schedule_id, row.workflow_id, row.occurrence_at, row.idempotency_key,
        row.trigger, row.status ?? "queued", 0, row.max_attempts, row.not_before, row.created_at,
      );
    if (Number(res.changes) !== 1) return null;
    return this.getRun(row.id)!;
  }

  getRun(id: string): RunRow | undefined {
    return this.db.prepare("SELECT * FROM runs WHERE id = ?").get(id) as RunRow | undefined;
  }

  listRuns(limit = 50, status?: string): any[] {
    const base = `SELECT r.*, w.name AS workflow_name, s.kind AS schedule_kind
      FROM runs r JOIN workflows w ON w.id = r.workflow_id
      LEFT JOIN schedules s ON s.id = r.schedule_id`;
    if (status) {
      return this.db
        .prepare(`${base} WHERE r.status = ? ORDER BY r.created_at DESC LIMIT ?`)
        .all(status, limit);
    }
    return this.db.prepare(`${base} ORDER BY r.created_at DESC LIMIT ?`).all(limit);
  }

  claimRuns(nowIso: string, workerId: string, limit: number, leaseSeconds = 60): RunRow[] {
    if (limit <= 0) return [];
    return this.tx(() => {
      const rows = this.db
        .prepare(
          `SELECT * FROM runs
           WHERE status = 'queued' AND (not_before IS NULL OR not_before <= ?)
           UNION ALL
           SELECT * FROM runs
           WHERE status = 'retrying' AND next_attempt_at IS NOT NULL AND next_attempt_at <= ?
           ORDER BY created_at LIMIT ?`,
        )
        .all(nowIso, nowIso, limit) as RunRow[];
      const lease = new Date(Date.parse(nowIso) + leaseSeconds * 1000).toISOString();
      for (const r of rows) {
        this.db
          .prepare(
            `UPDATE runs SET status='running', worker=?, attempt_count=attempt_count+1,
              started_at=COALESCE(started_at, ?), heartbeat_at=?, lease_until=?, error_message=NULL
             WHERE id=?`,
          )
          .run(workerId, nowIso, nowIso, lease, r.id);
      }
      return rows.map((r) => this.getRun(r.id)!);
    });
  }

  heartbeatRun(id: string, leaseSeconds = 60): void {
    const now = new Date().toISOString();
    const lease = new Date(Date.now() + leaseSeconds * 1000).toISOString();
    this.db.prepare("UPDATE runs SET heartbeat_at=?, lease_until=? WHERE id=?").run(now, lease, id);
  }

  finishRun(
    id: string,
    status: "succeeded" | "failed" | "waiting_for_human" | "canceled",
    patch: { error_class?: string; error_message?: string } = {},
  ): void {
    this.db
      .prepare(
        `UPDATE runs SET status=?, finished_at=?, lease_until=NULL, heartbeat_at=?,
          error_class=?, error_message=? WHERE id=?`,
      )
      .run(status, new Date().toISOString(), new Date().toISOString(),
        patch.error_class ?? null, patch.error_message ?? null, id);
  }

  scheduleRetry(id: string, nextAttemptAt: string, errorClass: string, errorMessage: string): void {
    this.db
      .prepare(
        `UPDATE runs SET status='retrying', next_attempt_at=?, lease_until=NULL,
          error_class=?, error_message=? WHERE id=?`,
      )
      .run(nextAttemptAt, errorClass, errorMessage, id);
  }

  cancelRun(id: string, errorMessage = "手动取消"): boolean {
    const res = this.db
      .prepare(
        `UPDATE runs SET status='canceled', finished_at=?, lease_until=NULL, error_message=?
         WHERE id=? AND status IN ('queued','running','retrying','waiting_for_human')`,
      )
      .run(new Date().toISOString(), errorMessage, id);
    return Number(res.changes) === 1;
  }

  resumeHumanRun(id: string): boolean {
    const res = this.db
      .prepare(
        `UPDATE runs SET status='queued', not_before=NULL, next_attempt_at=NULL,
          error_class=NULL, error_message=NULL, finished_at=NULL WHERE id=? AND status='waiting_for_human'`,
      )
      .run(id);
    return Number(res.changes) === 1;
  }

  recoverStaleRuns(): number {
    const now = new Date().toISOString();
    return this.tx(() => {
      const stale = this.db
        .prepare(`SELECT id FROM runs WHERE status='running' AND (heartbeat_at IS NULL OR heartbeat_at < ?)`)
        .all(new Date(Date.now() - 60_000).toISOString()) as { id: string }[];
      for (const r of stale) {
        this.db.prepare("UPDATE runs SET status='queued', lease_until=NULL WHERE id=?").run(r.id);
        this.addEvent(r.id, "recovered", "Worker 失联，Run 自动回到队列", { at: now });
      }
      return stale.length;
    });
  }

  // ---------------- events / skips / notifications ----------------
  addEvent(runId: string, type: string, message: string, data?: any): void {
    this.db
      .prepare("INSERT INTO run_events(run_id, at, type, message, data_json) VALUES(?,?,?,?,?)")
      .run(runId, new Date().toISOString(), type, message, data ? JSON.stringify(data) : null);
  }

  listEvents(runId: string): RunEventRow[] {
    return this.db
      .prepare("SELECT * FROM run_events WHERE run_id = ? ORDER BY id ASC")
      .all(runId) as RunEventRow[];
  }

  addSkip(scheduleId: string, occurrenceAt: string, reason: string): void {
    this.db
      .prepare("INSERT INTO schedule_skips(schedule_id, occurrence_at, reason, at) VALUES(?,?,?,?)")
      .run(scheduleId, occurrenceAt, reason, new Date().toISOString());
  }

  recentSkips(limit = 20): any[] {
    return this.db
      .prepare(
        `SELECT k.*, s.workflow_id, w.name AS workflow_name FROM schedule_skips k
         JOIN schedules s ON s.id = k.schedule_id JOIN workflows w ON w.id = s.workflow_id
         ORDER BY k.id DESC LIMIT ?`,
      )
      .all(limit);
  }

  addNotification(level: "info" | "warn" | "error", title: string, body: string, runId?: string): number {
    const res = this.db
      .prepare("INSERT INTO notifications(level,title,body,run_id,read,created_at) VALUES(?,?,?,?,0,?)")
      .run(level, title, body, runId ?? null, new Date().toISOString());
    return Number(res.lastInsertRowid);
  }

  listNotifications(limit = 30): NotificationRow[] {
    return this.db
      .prepare("SELECT * FROM notifications ORDER BY id DESC LIMIT ?")
      .all(limit) as NotificationRow[];
  }

  unreadNotifications(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE read = 0").get() as {
      n: number;
    };
    return Number(row.n);
  }

  markNotificationRead(id: number): void {
    this.db.prepare("UPDATE notifications SET read = 1 WHERE id = ?").run(id);
  }

  markAllNotificationsRead(): void {
    this.db.exec("UPDATE notifications SET read = 1");
  }

  // ---------------- artifacts ----------------
  addArtifact(row: ArtifactRow): void {
    this.db
      .prepare(
        `INSERT INTO artifacts(id,run_id,kind,name,path,size_bytes,sha256,retention_until,created_at)
         VALUES(?,?,?,?,?,?,?,?,?)`,
      )
      .run(row.id, row.run_id, row.kind, row.name, row.path, row.size_bytes, row.sha256,
        row.retention_until, row.created_at);
  }

  listArtifacts(limit = 50): any[] {
    return this.db
      .prepare(
        `SELECT a.*, w.name AS workflow_name FROM artifacts a
         JOIN runs r ON r.id = a.run_id JOIN workflows w ON w.id = r.workflow_id
         WHERE a.deleted_at IS NULL ORDER BY a.created_at DESC LIMIT ?`,
      )
      .all(limit);
  }

  listArtifactsByRun(runId: string): ArtifactRow[] {
    return this.db
      .prepare("SELECT * FROM artifacts WHERE run_id = ? AND deleted_at IS NULL ORDER BY created_at")
      .all(runId) as ArtifactRow[];
  }

  getArtifact(id: string): ArtifactRow | undefined {
    return this.db.prepare("SELECT * FROM artifacts WHERE id = ?").get(id) as ArtifactRow | undefined;
  }

  expiredArtifacts(nowIso: string): ArtifactRow[] {
    return this.db
      .prepare(
        `SELECT * FROM artifacts WHERE deleted_at IS NULL AND retention_until IS NOT NULL AND retention_until <= ?`,
      )
      .all(nowIso) as ArtifactRow[];
  }

  markArtifactDeleted(id: string): void {
    this.db.prepare("UPDATE artifacts SET deleted_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  }

  // ---------------- external ops ----------------
  getExternalOp(opKey: string): any | undefined {
    return this.db.prepare("SELECT * FROM external_operations WHERE op_key = ?").get(opKey);
  }

  upsertExternalOp(opKey: string, runId: string, step: string, state: string, externalId?: string): void {
    this.db
      .prepare(
        `INSERT INTO external_operations(op_key,run_id,step,state,external_id,updated_at)
         VALUES(?,?,?,?,?,?)
         ON CONFLICT(op_key) DO UPDATE SET state=excluded.state, external_id=COALESCE(excluded.external_id, external_operations.external_id),
           updated_at=excluded.updated_at`,
      )
      .run(opKey, runId, step, state, externalId ?? null, new Date().toISOString());
  }

  // ---------------- demo sites ----------------
  getDemoBatch(date: string): any | undefined {
    return this.db.prepare("SELECT * FROM demo_import_batches WHERE date = ?").get(date);
  }

  addDemoBatch(date: string, rows: number, filename: string): void {
    this.db
      .prepare("INSERT INTO demo_import_batches(date,rows,filename,created_at) VALUES(?,?,?,?)")
      .run(date, rows, filename, new Date().toISOString());
  }

  listDemoBatches(): any[] {
    return this.db.prepare("SELECT * FROM demo_import_batches ORDER BY date DESC").all();
  }

  // ---------------- stats ----------------
  stats(): Record<string, number> {
    const q = (sql: string) => Number((this.db.prepare(sql).get() as { n: number }).n);
    return {
      workflows: q("SELECT COUNT(*) AS n FROM workflows"),
      schedules: q("SELECT COUNT(*) AS n FROM schedules WHERE enabled = 1"),
      runs: q("SELECT COUNT(*) AS n FROM runs"),
      queued: q("SELECT COUNT(*) AS n FROM runs WHERE status IN ('queued','retrying')"),
      running: q("SELECT COUNT(*) AS n FROM runs WHERE status='running'"),
      succeeded: q("SELECT COUNT(*) AS n FROM runs WHERE status='succeeded'"),
      failed: q("SELECT COUNT(*) AS n FROM runs WHERE status='failed'"),
      waiting: q("SELECT COUNT(*) AS n FROM runs WHERE status='waiting_for_human'"),
    };
  }
}

export function newId(prefix = ""): string {
  return prefix + crypto.randomUUID();
}
