// 初始化：
// 1) 代码注册的任务 → 同步到 workflows / schedules（新任务自动出现，已改过的定时规则不覆盖）
// 2) 可选的 seed.json（仅测试 / 迁移用；生产任务由 src/tasks 注册）
import fs from "node:fs";
import path from "node:path";
import type { AppConfig, SeedFile } from "./types.ts";
import type { Db } from "./db.ts";
import { newId } from "./db.ts";
import { iso, nowMs, nextOccurrence } from "./time.ts";
import { tasks } from "./tasks/index.ts";

export function syncTasks(db: Db, config: AppConfig): number {
  let created = 0;
  const now = nowMs();
  const nowIso = iso(now);
  for (const task of tasks) {
    let workflow = db.getWorkflowByKey(task.key);
    if (!workflow) {
      db.insertWorkflow({
        id: newId("wf_"),
        key: task.key,
        name: task.name,
        recipe: task.key,
        steps_json: "[]",
        params_json: "{}",
        window_mode: "current",
        retention_days: config.defaultRetentionDays,
        delete_after_transfer: 0,
        browser_json: "{}",
        enabled: 1,
        created_at: nowIso,
      });
      workflow = db.getWorkflowByKey(task.key)!;
      created++;
    }
    const existingSchedule = db.getScheduleByWorkflow(workflow.id);
    if (!existingSchedule) {
      const schedule = {
        ...task.defaultSchedule,
        timezone: task.defaultSchedule.timezone || config.timezone,
      };
      const next = nextOccurrence(schedule, now, schedule.timezone);
      db.insertSchedule({
        id: newId("sch_"),
        workflow_id: workflow.id,
        kind: schedule.kind as any,
        expression: schedule.expression ?? null,
        every: schedule.every ?? null,
        anchor_at: schedule.anchor ?? null,
        timezone: schedule.timezone,
        misfire: (schedule.misfire || "run_once") as any,
        catchup_window_s: schedule.catchupWindowSeconds ?? 6 * 3600,
        overlap: (schedule.overlap || "skip") as any,
        jitter_s: schedule.jitterSeconds ?? 60,
        timeout_s: schedule.timeoutSeconds ?? 900,
        retry_json: JSON.stringify(schedule.retry || { maxAttempts: 2, backoffSeconds: [60, 300] }),
        enabled: schedule.enabled === false ? 0 : 1,
        next_run_at: iso(next),
        lease_until: null,
        created_at: nowIso,
      });
      created++;
    } else if (workflow.name !== task.name || workflow.recipe !== task.key) {
      db.updateWorkflow(task.key, { name: task.name });
    }
  }
  return created;
}

/** 供测试 / 迁移：从 seed 文件导入步骤型任务（生产环境不使用） */
export function seedFromFile(db: Db, config: AppConfig): number {
  if (!config.seedFile) return 0;
  const file = path.resolve(config.seedFile);
  if (!fs.existsSync(file)) return 0;
  const seed = JSON.parse(fs.readFileSync(file, "utf8")) as SeedFile;
  let created = 0;
  const now = nowMs();
  const nowIso = iso(now);
  for (const wf of seed.workflows) {
    if (db.getWorkflowByKey(wf.key)) continue;
    const workflowId = newId("wf_");
    const sched = wf.schedule || ({} as any);
    const scheduleConfig = {
      kind: sched.kind || "cron",
      expression: sched.expression,
      every: sched.every,
      anchor: sched.anchor,
      timezone: sched.timezone || config.timezone,
      misfire: sched.misfire || "run_once",
      catchupWindowSeconds: sched.catchupWindowSeconds ?? 21600,
      overlap: sched.overlap || "skip",
      jitterSeconds: sched.jitterSeconds ?? 120,
      timeoutSeconds: sched.timeoutSeconds ?? 900,
      retry: sched.retry || { maxAttempts: 2, backoffSeconds: [60, 300] },
    };
    const next = nextOccurrence(scheduleConfig as any, now, scheduleConfig.timezone);
    db.tx(() => {
      db.insertWorkflow({
        id: workflowId,
        key: wf.key,
        name: wf.name,
        recipe: wf.recipe || "steps",
        steps_json: JSON.stringify(wf.steps || []),
        params_json: JSON.stringify(wf.params || {}),
        window_mode: wf.windowMode || "current",
        retention_days: wf.retentionDays ?? config.defaultRetentionDays,
        delete_after_transfer: wf.deleteAfterTransfer ? 1 : 0,
        browser_json: JSON.stringify(wf.browser || {}),
        enabled: 1,
        created_at: nowIso,
      });
      db.insertSchedule({
        id: newId("sch_"),
        workflow_id: workflowId,
        kind: scheduleConfig.kind as any,
        expression: scheduleConfig.expression ?? null,
        every: scheduleConfig.every ?? null,
        anchor_at: scheduleConfig.anchor ?? null,
        timezone: scheduleConfig.timezone,
        misfire: scheduleConfig.misfire as any,
        catchup_window_s: scheduleConfig.catchupWindowSeconds,
        overlap: scheduleConfig.overlap as any,
        jitter_s: scheduleConfig.jitterSeconds,
        timeout_s: scheduleConfig.timeoutSeconds,
        retry_json: JSON.stringify(scheduleConfig.retry),
        enabled: sched.enabled === false ? 0 : 1,
        next_run_at: iso(next),
        lease_until: null,
        created_at: nowIso,
      });
    });
    created++;
  }
  return created;
}
