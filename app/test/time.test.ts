import test from "node:test";
import assert from "node:assert/strict";
import {
  parseEvery,
  intervalNext,
  intervalOccurrences,
  cronNext,
  cronOccurrences,
  previousDate,
  localDate,
  localStamp,
  buildWindow,
} from "../src/time.ts";

const TZ = "America/New_York";

test("parseEvery 支持 h/m/d/s", () => {
  assert.equal(parseEvery("10h"), 36_000_000);
  assert.equal(parseEvery("30m"), 1_800_000);
  assert.equal(parseEvery("1d"), 86_400_000);
  assert.equal(parseEvery("90s"), 90_000);
  assert.throws(() => parseEvery("10 hours"));
});

test("interval 锚定计算：严格大于当前时刻且不漂移", () => {
  const anchor = Date.parse("2026-12-10T00:00:00-05:00");
  const every = 10 * 3_600_000;
  // 09:00 之后 → 10:00
  assert.equal(new Date(intervalNext(anchor, every, Date.parse("2026-12-10T14:00:00Z"))).toISOString(),
    "2026-12-10T15:00:00.000Z");
  // 恰好 10:00 → 20:00
  assert.equal(new Date(intervalNext(anchor, every, Date.parse("2026-12-10T15:00:00Z"))).toISOString(),
    "2026-12-11T01:00:00.000Z");
  // 执行耗时 15 分钟不会让下一次漂移
  const afterRun = Date.parse("2026-12-10T15:15:00Z");
  assert.equal(new Date(intervalNext(anchor, every, afterRun)).toISOString(),
    "2026-12-11T01:00:00.000Z");
});

test("intervalOccurrences 生成窗口内的触发点", () => {
  const anchor = Date.parse("2026-12-10T00:00:00-05:00");
  const every = 10 * 3_600_000;
  const list = intervalOccurrences(anchor, every, anchor, anchor + 30 * 3_600_000, 10).map((t) =>
    new Date(t).toISOString()
  );
  assert.deepEqual(list, [
    "2026-12-10T05:00:00.000Z",
    "2026-12-10T15:00:00.000Z",
    "2026-12-11T01:00:00.000Z",
    "2026-12-11T11:00:00.000Z",
  ]);
});

test("cron 每天 09:00 按时区展开", () => {
  const after = Date.parse("2026-12-10T12:00:00Z"); // 纽约 12-10 07:00
  const next = cronNext("0 9 * * *", after, TZ);
  assert.equal(new Date(next).toISOString(), "2026-12-10T14:00:00.000Z"); // 纽约 09:00 = 14:00Z
});

test("cron 正确处理 DST：春季 09:00 由 EST(14:00Z) 变 EDT(13:00Z)", () => {
  const after = Date.parse("2026-03-07T20:00:00Z"); // 03-07 15:00 EST
  const next = cronNext("0 9 * * *", after, TZ);
  assert.equal(new Date(next).toISOString(), "2026-03-08T13:00:00.000Z");
});

test("cronOccurrences 补跑窗口", () => {
  const from = Date.parse("2026-12-08T00:00:00Z");
  const to = Date.parse("2026-12-10T23:59:59Z");
  const list = cronOccurrences("0 9 * * *", TZ, from, to, 20);
  assert.equal(list.length, 3);
});

test("日期窗口：previous-day 跨月", () => {
  assert.equal(previousDate("2026-12-10"), "2026-12-09");
  assert.equal(previousDate("2026-01-01"), "2025-12-31");
  assert.equal(previousDate("2028-03-01"), "2028-02-29");
});

test("buildWindow：09:00 的日切任务取前一天", () => {
  const occurrence = Date.parse("2026-12-11T14:00:00Z"); // 纽约 12-11 09:00
  const w = buildWindow("previous-day", occurrence, TZ);
  assert.equal(w.date, "2026-12-10");
  assert.equal(w.stamp, "2026-12-11T09:00");
  assert.equal(localDate(occurrence, TZ), "2026-12-11");
  assert.equal(localStamp(occurrence, TZ), "2026-12-11T09:00");
});
