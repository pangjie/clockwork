// Worker 池：认领 Run → 启动浏览器 → 执行步骤 → 成功/重试/人工/失败
import type { AppConfig, RunRow } from "./types.ts";
import type { Db } from "./db.ts";
import type { BrowserManager } from "./browser.ts";
import { RunContext, RunAborted, AuthError, StepError } from "./run-context.ts";
import { ExternalOps } from "./external-ops.ts";
import { executeWorkflow } from "./steps.ts";
import { getTask } from "./tasks/index.ts";
import { buildWindow, iso, nowMs, parseIso } from "./time.ts";

type Classified = { kind: "canceled" | "auth" | "retryable" | "fatal"; className: string; message: string };

export class Runner {
  private active = new Map<string, Promise<void>>();
  private contexts = new Map<string, RunContext>();
  private timer: NodeJS.Timeout | null = null;
  private stopping = false;

  private db: Db;
  private cfg: AppConfig;
  private browser: BrowserManager;
  private secrets: Record<string, { username: string; password: string }>;
  private log: (...args: any[]) => void;

  constructor(
    db: Db,
    cfg: AppConfig,
    browser: BrowserManager,
    secrets: Record<string, { username: string; password: string }>,
    log: (...args: any[]) => void = console.log,
  ) {
    this.db = db;
    this.cfg = cfg;
    this.browser = browser;
    this.secrets = secrets;
    this.log = log;
  }

  start(): void {
    const recovered = this.db.recoverStaleRuns();
    if (recovered > 0) this.log(`[runner] 启动恢复：${recovered} 个失联 Run 回到队列`);
    this.timer = setInterval(() => {
      this.poll().catch((err) => this.log("[runner] poll 失败：", err));
    }, 500);
    this.timer.unref?.();
    void this.poll();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const ctx of this.contexts.values()) ctx.abort("canceled");
    await Promise.allSettled([...this.active.values()]);
  }

  get activeCount(): number {
    return this.active.size;
  }

  isActive(runId: string): boolean {
    return this.active.has(runId);
  }

  private async poll(): Promise<void> {
    if (this.stopping) return;
    const slots = this.cfg.concurrency - this.active.size;
    if (slots <= 0) return;
    const runs = this.db.claimRuns(iso(nowMs()), "local", slots);
    for (const run of runs) {
      const p = this.runOne(run)
        .catch((err) => this.log(`[runner] Run ${run.id} 未捕获错误：`, err))
        .finally(() => {
          this.active.delete(run.id);
          this.contexts.delete(run.id);
        });
      this.active.set(run.id, p);
    }
  }

  private async runOne(run: RunRow): Promise<void> {
    const schedule = this.db.getSchedule(run.schedule_id);
    const workflow = this.db.getWorkflow(run.workflow_id);
    if (!schedule || !workflow) {
      this.db.finishRun(run.id, "failed", { error_class: "config", error_message: "日程或任务不存在" });
      return;
    }
    const tz = schedule.timezone || this.cfg.timezone;
    const occurrence = parseIso(run.occurrence_at);
    const window = buildWindow((workflow.window_mode as any) || "current", occurrence, tz);
    const ctx = new RunContext(
      { db: this.db, config: this.cfg, browser: this.browser, secrets: this.secrets },
      run, workflow, schedule, window, new ExternalOps(this.db), tz,
    );
    this.contexts.set(run.id, ctx);

    const timeoutMs = Math.max(10, schedule.timeout_s) * 1000;
    const startedAt = Date.now();
    let timer: NodeJS.Timeout | null = null;
    const hb = setInterval(() => this.db.heartbeatRun(run.id, 60), 5_000);
    hb.unref?.();
    this.db.addEvent(
      run.id, "running",
      `Worker 开始执行（第 ${run.attempt_count}/${run.max_attempts} 次尝试，业务窗口 ${window.date}）`,
      { window, tz, timeoutMs },
    );

    const task = getTask(workflow.recipe);
    try {
      await Promise.race([
        task ? task.run(ctx) : executeWorkflow(ctx),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            ctx.abort("timeout");
            void ctx.close(false);
            reject(new RunAborted("timeout"));
          }, timeoutMs);
          timer.unref?.();
        }),
      ]);
      await ctx.close(false);
      const secs = ((Date.now() - startedAt) / 1000).toFixed(1);
      this.db.finishRun(run.id, "succeeded");
      this.db.addEvent(run.id, "succeeded", `运行成功（耗时 ${secs}s）`);
      this.log(`[runner] ✓ ${workflow.key} run=${run.id.slice(-8)} ${secs}s`);
    } catch (err) {
      const cls = this.classify(err, ctx);
      await ctx.captureFailure().catch(() => {});
      await ctx.close(true).catch(() => {});
      const secs = ((Date.now() - startedAt) / 1000).toFixed(1);

      if (cls.kind === "canceled") {
        this.db.finishRun(run.id, "canceled", { error_class: cls.className, error_message: cls.message });
        this.db.addEvent(run.id, "canceled", `已取消（${secs}s）`);
      } else if (cls.kind === "auth") {
        this.db.finishRun(run.id, "waiting_for_human", {
          error_class: cls.className, error_message: cls.message,
        });
        this.db.addEvent(run.id, "waiting_for_human", cls.message);
        this.db.addNotification("warn", `需要人工处理：${workflow.name}`, cls.message, run.id);
      } else if (cls.kind === "retryable" && run.attempt_count < run.max_attempts) {
        const retry = JSON.parse(schedule.retry_json || "{}");
        const backoff: number[] = retry.backoffSeconds || [60, 300];
        const delay = backoff[Math.min(run.attempt_count - 1, backoff.length - 1)] ?? 60;
        this.db.scheduleRetry(run.id, iso(Date.now() + delay * 1000), cls.className, cls.message);
        this.db.addEvent(
          run.id, "retrying",
          `第 ${run.attempt_count} 次尝试失败：${cls.message}；${delay}s 后重试（${run.attempt_count + 1}/${run.max_attempts}）`,
        );
        this.log(`[runner] ↻ ${workflow.key} run=${run.id.slice(-8)} ${cls.message}`);
      } else {
        this.db.finishRun(run.id, "failed", { error_class: cls.className, error_message: cls.message });
        this.db.addEvent(run.id, "failed", `运行失败（${secs}s）：${cls.message}`);
        this.db.addNotification("warn", `任务失败：${workflow.name}`, cls.message, run.id);
        this.log(`[runner] ✗ ${workflow.key} run=${run.id.slice(-8)} ${cls.message}`);
      }
    } finally {
      if (timer) clearTimeout(timer);
      clearInterval(hb);
    }
  }

  private classify(err: unknown, ctx: RunContext): Classified {
    const msg = (err as Error)?.message || String(err);
    if (ctx.aborted === "canceled") return { kind: "canceled", className: "canceled", message: msg };
    if (err instanceof RunAborted) {
      return { kind: "retryable", className: "timeout", message: "运行超时（浏览器已关闭）" };
    }
    if (err instanceof AuthError) return { kind: "auth", className: "auth", message: msg };
    if (err instanceof StepError) {
      return { kind: err.retryable ? "retryable" : "fatal", className: err.retryable ? "step_retryable" : "step_fatal", message: msg };
    }
    const retryable = /Timeout|timeout|net::|ECONN|Target closed|Browser has been closed|Navigation failed/i.test(msg);
    return { kind: retryable ? "retryable" : "fatal", className: retryable ? "transient" : "unknown", message: msg };
  }

  async cancel(runId: string): Promise<boolean> {
    const run = this.db.getRun(runId);
    if (!run) return false;
    const ctx = this.contexts.get(runId);
    if (run.status === "running" && ctx) {
      ctx.abort("canceled");
      await ctx.close(false).catch(() => {});
      return true;
    }
    const ok = this.db.cancelRun(runId);
    if (ok) this.db.addEvent(runId, "canceled", "手动取消");
    return ok;
  }

  resumeHuman(runId: string): boolean {
    const ok = this.db.resumeHumanRun(runId);
    if (ok) this.db.addEvent(runId, "resumed", "人工处理完成，重新排队");
    return ok;
  }
}
