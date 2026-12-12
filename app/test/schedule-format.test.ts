import test from "node:test";
import assert from "node:assert/strict";
import { formatEvery, formatScheduleRule } from "../src/schedule-format.ts";

test("定时规则展示：每天 / 每周 / 每月 / 间隔", () => {
  assert.equal(
    formatScheduleRule({ kind: "cron", expression: "0 8 * * *", every: null, timezone: "America/New_York" }),
    "每天 08:00（America/New_York）",
  );
  assert.equal(
    formatScheduleRule({ kind: "cron", expression: "30 9 * * 1", every: null, timezone: "Asia/Shanghai" }),
    "周一 09:30（Asia/Shanghai）",
  );
  assert.equal(
    formatScheduleRule({ kind: "cron", expression: "0 8 1 * *", every: null, timezone: "UTC" }),
    "每月 1 日 08:00（UTC）",
  );
  assert.equal(
    formatScheduleRule({ kind: "interval", expression: null, every: "6h", timezone: "UTC" }),
    "每 6 小时（UTC）",
  );
  assert.equal(formatEvery("15m"), "每 15 分钟");
});
