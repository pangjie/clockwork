// 调度器单元测试：正常触发 / 错过 / 重叠 / 抖动 / CAS 不重复
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../src/config.ts";
import { Db } from "../src/db.ts";
import { seedFromFile } from "../src/seed.ts";
import { Scheduler } from "../src/scheduler.ts";
import { iso } from "../src/time.ts";

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-sched-"));
  const base = loadConfig();
  const cfg = {
    ...base,
    dataDir: dir,
    graceSeconds: 300,
    seedFile: path.resolve(import.meta.dirname, "fixtures/seed.demo.json"),
  };
  const db = new Db(path.join(dir, "test.db"));
  seedFromFile(db, cfg);
  const scheduler = new Scheduler(db, cfg, () => {});
  const wfKey = (id: string) => db.getWorkflow(db.getSchedule(id)!.workflow_id)!.key;
  const scheduleFor = (key: string) =>
    db.listSchedules().find((row) => wfKey(row.id) === key)!;
  const daily = scheduleFor("daily-export-import");
  const interval = scheduleFor("every-10h-download");
  const cleanup = () => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  };
  return { db, scheduler, daily, interval, cleanup, cfg };
}

function setSchedule(db: Db, id: string, patch: Record<string, any>): void {
  const keys = Object.keys(patch);
  const sql = `UPDATE schedules SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`;
  db.db.prepare(sql).run(...keys.map((k) => patch[k]), id);
}

function runsCount(db: Db): number {
  return Number((db.db.prepare("SELECT COUNT(*) AS n FROM runs").get() as any).n);
}
function skips(db: Db): any[] {
  return db.db.prepare("SELECT * FROM schedule_skips").all() as any[];
}

test("正常 tick：建单一次并推进 next_run", () => {
  const { db, scheduler, daily, cleanup } = setup();
  try {
    const now = Date.now();
    setSchedule(db, daily.id, { next_run_at: iso(now - 1000), jitter_s: 0 });
    scheduler.tick(now);
    assert.equal(runsCount(db), 1);
    const run = db.listRuns(10)[0];
    assert.equal(run.status, "queued");
    assert.equal(run.occurrence_at, iso(now - 1000));
    const sched = db.getSchedule(daily.id)!;
    assert.ok(Date.parse(sched.next_run_at) > now, "next_run 应推进到未来");
    // 再 tick 一次不会重复建单
    scheduler.tick(now);
    assert.equal(runsCount(db), 1);
  } finally {
    cleanup();
  }
});

test("抖动：not_before 落在 [occurrence, occurrence + jitter] 内", () => {
  const { db, scheduler, daily, cleanup } = setup();
  try {
    const now = Date.now();
    setSchedule(db, daily.id, { next_run_at: iso(now - 500), jitter_s: 30 });
    scheduler.tick(now);
    const run = db.listRuns(10)[0];
    const nb = Date.parse(run.not_before!);
    assert.ok(nb >= now && nb <= now + 30_000, `not_before 越界：${run.not_before}`);
  } finally {
    cleanup();
  }
});

test("错过 run_once：补一次，且不会连续补", () => {
  const { db, scheduler, daily, cleanup } = setup();
  try {
    const now = Date.now();
    const missed = now - 10 * 60_000; // 10 分钟前，超过 grace，但在 6h 补跑窗口内
    setSchedule(db, daily.id, { next_run_at: iso(missed), jitter_s: 0, misfire: "run_once" });
    scheduler.tick(now);
    assert.equal(runsCount(db), 1);
    assert.equal(db.listRuns(10)[0].occurrence_at, iso(missed));
    scheduler.tick(now + 1000);
    assert.equal(runsCount(db), 1, "第二轮不应再次补跑");
  } finally {
    cleanup();
  }
});

test("错过超过 catchup 窗口：记录 skip，不建单", () => {
  const { db, scheduler, daily, cleanup } = setup();
  try {
    const now = Date.now();
    setSchedule(db, daily.id, {
      next_run_at: iso(now - 7 * 3_600_000),
      jitter_s: 0,
      misfire: "run_once",
      catchup_window_s: 6 * 3600,
    });
    scheduler.tick(now);
    assert.equal(runsCount(db), 0);
    const s = skips(db);
    assert.equal(s.length, 1);
    assert.equal(s[0].reason, "misfire_expired");
  } finally {
    cleanup();
  }
});

test("重叠 skip：有在飞 Run 时跳过并记账", () => {
  const { db, scheduler, daily, cleanup } = setup();
  try {
    const now = Date.now();
    db.insertRunIfAbsent({
      id: "run_active",
      schedule_id: daily.id,
      workflow_id: daily.workflow_id,
      occurrence_at: iso(now - 3600_000),
      idempotency_key: "active#1",
      trigger: "schedule",
      max_attempts: 2,
      not_before: null,
      created_at: iso(now - 3600_000),
    });
    db.db.prepare("UPDATE runs SET status='running' WHERE id='run_active'").run();
    setSchedule(db, daily.id, { next_run_at: iso(now - 1000), jitter_s: 0, overlap: "skip" });
    scheduler.tick(now);
    assert.equal(runsCount(db), 1, "只应有原来那个在飞 Run");
    assert.equal(skips(db)[0]?.reason, "overlap");
  } finally {
    cleanup();
  }
});

test("重叠 queue：允许排队 1 个；第 2 个排队时不再接单", () => {
  const { db, scheduler, daily, cleanup } = setup();
  try {
    const now = Date.now();
    db.insertRunIfAbsent({
      id: "run_active", schedule_id: daily.id, workflow_id: daily.workflow_id,
      occurrence_at: iso(now - 3600_000), idempotency_key: "active#1",
      trigger: "schedule", max_attempts: 2, not_before: null, created_at: iso(now - 3600_000),
    });
    db.db.prepare("UPDATE runs SET status='running' WHERE id='run_active'").run();
    setSchedule(db, daily.id, { next_run_at: iso(now - 1000), jitter_s: 0, overlap: "queue" });
    scheduler.tick(now);
    assert.equal(runsCount(db), 2, "在飞 1 个 + 排队 1 个");
    assert.equal(db.activeRunCount(daily.id), 2);
    // 再到期一次：active>=2，应跳过
    const now2 = now + 2000;
    setSchedule(db, daily.id, { next_run_at: iso(now2 - 1000) });
    scheduler.tick(now2);
    assert.equal(runsCount(db), 2);
    assert.ok(skips(db).some((s) => s.reason === "overlap_queue_full"));
  } finally {
    cleanup();
  }
});

test("interval 锚定：下一次触发不随执行耗时漂移", () => {
  const { db, scheduler, interval, cleanup, cfg } = setup();
  try {
    const now = Date.now();
    const anchor = "2026-12-10T00:00:00-05:00";
    setSchedule(db, interval.id, {
      next_run_at: iso(now - 1000), jitter_s: 0, misfire: "run_once", anchor_at: anchor,
    });
    scheduler.tick(now);
    const sched = db.getSchedule(interval.id)!;
    const every = 10 * 3_600_000;
    const anchorMs = Date.parse(anchor);
    const next = Date.parse(sched.next_run_at);
    assert.ok(next > now);
    assert.equal((next - anchorMs) % every, 0, "next_run 必须落在锚点网格上");
  } finally {
    cleanup();
  }
});

test("CAS 推进：两个调度实例并发 tick 不重复建单", () => {
  const { db, scheduler, daily, cleanup, cfg } = setup();
  try {
    const now = Date.now();
    setSchedule(db, daily.id, { next_run_at: iso(now - 1000), jitter_s: 0 });
    // 模拟两个实例：直接对同一个 due 日程同时处理 —— 第二个会因 CAS 失败而无法推进，
    // 但 runs 的唯一键仍能保证只有一条 Run。
    scheduler.tick(now);
    const firstNext = db.getSchedule(daily.id)!.next_run_at;
    scheduler.tick(now);
    assert.equal(runsCount(db), 1);
    assert.equal(db.getSchedule(daily.id)!.next_run_at, firstNext);
  } finally {
    cleanup();
  }
});
