// 调度器：tick → 领取到期日程 → 计算 occurrence → 幂等建 Run → CAS 推进 next_run
// 单一写者原则：next_run_at 只在这里推进；Worker 不碰日程。
import type { AppConfig, ScheduleConfig, ScheduleRow } from "./types.ts";
import type { Db } from "./db.ts";
import { newId } from "./db.ts";
import { iso, nowMs, parseIso, nextOccurrence, occurrencesBetween } from "./time.ts";

export function scheduleConfigFromRow(row: ScheduleRow): ScheduleConfig {
  return {
    kind: row.kind,
    expression: row.expression ?? undefined,
    every: row.every ?? undefined,
    anchor: row.anchor_at ?? undefined,
    timezone: row.timezone,
    misfire: row.misfire,
    catchupWindowSeconds: row.catchup_window_s,
    overlap: row.overlap,
    jitterSeconds: row.jitter_s,
    timeoutSeconds: row.timeout_s,
    retry: JSON.parse(row.retry_json),
  };
}

export class Scheduler {
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  private db: Db;
  private cfg: AppConfig;
  private log: (...args: any[]) => void;

  constructor(db: Db, cfg: AppConfig, log: (...args: any[]) => void = console.log) {
    this.db = db;
    this.cfg = cfg;
    this.log = log;
  }

  start(): void {
    this.timer = setInterval(() => {
      this.tick().catch((err) => this.log("[scheduler] tick 失败：", err));
    }, this.cfg.tickMs);
    this.timer.unref?.();
    this.tick().catch((err) => this.log("[scheduler] 首次 tick 失败：", err));
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** 一次调度循环；返回本轮处理的日程数（测试里可直接调用） */
  async tick(now: number = nowMs()): Promise<number> {
    if (this.ticking) return 0; // 防止 tick 重入
    this.ticking = true;
    try {
      const due = this.db.claimDueSchedules(iso(now));
      for (const schedule of due) {
        try {
          this.process(schedule, now);
        } catch (err) {
          this.log(`[scheduler] 日程 ${schedule.id} 处理失败：`, (err as Error).message);
          this.db.addNotification("warn", "日程处理失败", `${schedule.id}：${(err as Error).message}`);
        } finally {
          this.db.releaseScheduleLease(schedule.id);
        }
      }
      return due.length;
    } finally {
      this.ticking = false;
    }
  }

  private process(schedule: ScheduleRow, now: number): void {
    const wf = this.db.getWorkflow(schedule.workflow_id);
    if (!wf || !wf.enabled) {
      this.db.setScheduleEnabled(schedule.id, false);
      return;
    }
    const tz = schedule.timezone || this.cfg.timezone;
    const observedIso = schedule.next_run_at;
    const observed = parseIso(observedIso);
    const graceMs = this.cfg.graceSeconds * 1000;
    const missed = now - observed > graceMs;
    const cfg = scheduleConfigFromRow(schedule);

    let occurrences: number[] = [];
    let skipReason: string | null = null;

    if (!missed) {
      occurrences = [observed];
    } else if (schedule.misfire === "run_once") {
      // 错过只补一次，且必须在 catchup 窗口内
      if (now - observed <= schedule.catchup_window_s * 1000) occurrences = [observed];
      else skipReason = "misfire_expired";
    } else if (schedule.misfire === "backfill") {
      occurrences = occurrencesBetween(cfg, observed, now, tz, 20);
      if (occurrences.length === 0) skipReason = "misfire_expired";
    } else {
      skipReason = "misfire";
    }

    // 重叠保护：同一日程最多一个「在飞」的 Run
    if (occurrences.length > 0) {
      const active = this.db.activeRunCount(schedule.id);
      if (active > 0) {
        if (schedule.overlap === "skip") {
          skipReason = "overlap";
          occurrences = [];
        } else if (schedule.overlap === "queue") {
          if (active >= 2) {
            skipReason = "overlap_queue_full";
            occurrences = [];
          }
        } else {
          // replace：只对幂等步骤安全，这里显式记录
          for (const id of this.db.activeRunIds(schedule.id)) {
            this.db.cancelRun(id, "被 overlap=replace 策略终止");
            this.db.addEvent(id, "canceled", "被 overlap=replace 策略终止");
          }
        }
      }
    }

    let next: number;
    try {
      next = nextOccurrence(cfg, Math.max(now, observed), tz);
    } catch (err) {
      this.db.addNotification("warn", "日程配置无效", `${schedule.id}：${(err as Error).message}`);
      this.db.setScheduleEnabled(schedule.id, false);
      return;
    }

    const jitterMs = Math.max(0, schedule.jitter_s) * 1000;
    const retry = JSON.parse(schedule.retry_json);
    const maxAttempts = Number(retry?.maxAttempts ?? 2);
    const nowIso = iso(now);

    const result = this.db.tx(() => {
      if (skipReason) {
        this.db.addSkip(schedule.id, observedIso, skipReason);
      } else {
        for (const occ of occurrences) {
          const notBefore = Math.max(occ, now) + Math.floor(Math.random() * Math.max(jitterMs, 1));
          const run = this.db.insertRunIfAbsent({
            id: newId("run_"),
            schedule_id: schedule.id,
            workflow_id: schedule.workflow_id,
            occurrence_at: iso(occ),
            idempotency_key: `${schedule.id}#${iso(occ)}`,
            trigger: "schedule",
            max_attempts: maxAttempts,
            not_before: iso(notBefore),
            created_at: nowIso,
          });
          if (run) {
            this.db.addEvent(
              run.id,
              "queued",
              `进入队列（occurrence ${iso(occ)}，尝试上限 ${maxAttempts}）`,
              { occurrence_at: iso(occ), trigger: "schedule" },
            );
          }
        }
      }
      const advanced = this.db.advanceNextRun(schedule.id, observedIso, iso(next));
      return { advanced, skipReason };
    });

    if (!result.advanced) {
      this.log(`[scheduler] CAS 冲突：日程 ${schedule.id} 已被其他实例推进，跳过`);
    }
  }

  /** 手动「立即运行」：不占 occurrence，不推进 next_run（评审补丁：手动运行显式生成 run） */
  runNow(scheduleId: string, occurrenceMs: number = nowMs()): any {
    const schedule = this.db.getSchedule(scheduleId);
    if (!schedule) throw new Error("日程不存在");
    const retry = JSON.parse(schedule.retry_json);
    const run = this.db.insertRunIfAbsent({
      id: newId("run_"),
      schedule_id: scheduleId,
      workflow_id: schedule.workflow_id,
      occurrence_at: iso(occurrenceMs),
      idempotency_key: `${scheduleId}#manual#${iso(occurrenceMs)}`,
      trigger: "manual",
      max_attempts: Number(retry?.maxAttempts ?? 2),
      not_before: null,
      created_at: iso(nowMs()),
    });
    if (!run) throw new Error("同一毫秒的重复手动运行，已忽略");
    this.db.addEvent(run.id, "queued", "手动触发");
    return run;
  }

  /** 恢复日程：按当前时刻重算 next_run（用于暂停后恢复） */
  resume(scheduleId: string): void {
    const schedule = this.db.getSchedule(scheduleId);
    if (!schedule) throw new Error("日程不存在");
    const cfg = scheduleConfigFromRow(schedule);
    const tz = schedule.timezone || this.cfg.timezone;
    const next = nextOccurrence(cfg, nowMs(), tz);
    this.db.tx(() => {
      this.db.setScheduleEnabled(scheduleId, true);
      this.db.db.prepare("UPDATE schedules SET next_run_at=? WHERE id=?").run(iso(next), scheduleId);
    });
  }

  pause(scheduleId: string): void {
    this.db.setScheduleEnabled(scheduleId, false);
  }
}
