// 时间与调度数学：cron / interval / 本地日期窗口
// 全部用毫秒时间戳计算，时区只影响「人类可读日期」与 cron 展开。
import { CronExpressionParser } from "cron-parser";
import type { ScheduleConfig, WindowInfo } from "./types.ts";

export function nowMs(): number {
  return Date.now();
}
export function iso(ms: number | Date): string {
  return new Date(ms).toISOString();
}
export function parseIso(s: string): number {
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`无法解析时间：${s}`);
  return t;
}

/** "10h" / "30m" / "1d" / "90s" → 毫秒 */
export function parseEvery(text: string): number {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(s|m|h|d)\s*$/i.exec(text || "");
  if (!m) throw new Error(`无效的 interval 表达式：${text}（示例：10h / 30m / 1d）`);
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const mult = unit === "s" ? 1000 : unit === "m" ? 60_000 : unit === "h" ? 3_600_000 : 86_400_000;
  return Math.round(n * mult);
}

/** interval 的下一次触发：anchor + k×every，严格大于 afterMs（锚定，不漂移） */
export function intervalNext(anchorMs: number, everyMs: number, afterMs: number): number {
  if (afterMs < anchorMs) return anchorMs;
  const k = Math.floor((afterMs - anchorMs) / everyMs) + 1;
  return anchorMs + k * everyMs;
}

/** interval 在 [fromMs, toMs] 内的所有触发点（含端点），最多 limit 个 */
export function intervalOccurrences(
  anchorMs: number,
  everyMs: number,
  fromMs: number,
  toMs: number,
  limit = 100,
): number[] {
  if (toMs < anchorMs || fromMs > toMs) return [];
  const start = Math.max(0, Math.ceil((fromMs - anchorMs) / everyMs));
  const out: number[] = [];
  for (let k = start; k < start + limit; k++) {
    const t = anchorMs + k * everyMs;
    if (t > toMs) break;
    out.push(t);
  }
  return out;
}

/** cron 的下一次触发，严格大于 afterMs（cron-parser 负责时区与 DST） */
export function cronNext(expression: string, afterMs: number, timezone: string): number {
  const it = CronExpressionParser.parse(expression, {
    currentDate: new Date(afterMs),
    tz: timezone,
  });
  return it.next().getTime();
}

/** cron 在 [fromMs, toMs] 内的触发点（含端点），最多 limit 个 */
export function cronOccurrences(
  expression: string,
  timezone: string,
  fromMs: number,
  toMs: number,
  limit = 100,
): number[] {
  if (toMs < fromMs) return [];
  const it = CronExpressionParser.parse(expression, {
    currentDate: new Date(fromMs - 1),
    tz: timezone,
  });
  const out: number[] = [];
  for (let i = 0; i < limit; i++) {
    const t = it.next().getTime();
    if (t > toMs) break;
    out.push(t);
  }
  return out;
}

/** 根据日程配置求「严格晚于 afterMs 的下一次触发」 */
export function nextOccurrence(schedule: ScheduleConfig, afterMs: number, fallbackTz: string): number {
  const tz = schedule.timezone || fallbackTz;
  if (schedule.kind === "cron") {
    if (!schedule.expression) throw new Error("cron 日程缺少 expression");
    return cronNext(schedule.expression, afterMs, tz);
  }
  if (!schedule.every) throw new Error("interval 日程缺少 every");
  const anchor = schedule.anchor ? parseIso(schedule.anchor) : afterMs;
  return intervalNext(anchor, parseEvery(schedule.every), afterMs);
}

/** 某次 occurrence 之后、[fromMs, toMs] 区间内的触发点（用于 backfill） */
export function occurrencesBetween(
  schedule: ScheduleConfig,
  fromMs: number,
  toMs: number,
  fallbackTz: string,
  limit = 50,
): number[] {
  const tz = schedule.timezone || fallbackTz;
  if (schedule.kind === "cron") {
    if (!schedule.expression) return [];
    return cronOccurrences(schedule.expression, tz, fromMs, toMs, limit);
  }
  if (!schedule.every) return [];
  const anchor = schedule.anchor ? parseIso(schedule.anchor) : fromMs;
  return intervalOccurrences(anchor, parseEvery(schedule.every), fromMs, toMs, limit);
}

/** 按 IANA 时区取本地日期 YYYY-MM-DD */
export function localDate(ms: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** 按 IANA 时区取本地时间戳 YYYY-MM-DDTHH:mm */
export function localStamp(ms: number, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** YYYY-MM-DD 减一天（纯日期运算，不涉及时区） */
export function previousDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = Date.UTC(y, m - 1, d) - 86_400_000;
  const dt = new Date(t);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** 业务窗口：日切任务取「previous-day」，高频任务取「current」 */
export function buildWindow(
  mode: "previous-day" | "current",
  occurrenceMs: number,
  timezone: string,
): WindowInfo {
  const occurrenceDate = localDate(occurrenceMs, timezone);
  return {
    date: mode === "previous-day" ? previousDate(occurrenceDate) : occurrenceDate,
    stamp: localStamp(occurrenceMs, timezone),
    occurrenceAt: iso(occurrenceMs),
    mode,
  };
}

/** 供 API / UI 的本地展示 */
export function displayLocal(msOrIso: number | string, timezone: string): string {
  const ms = typeof msOrIso === "number" ? msOrIso : parseIso(msOrIso);
  const p = new Intl.DateTimeFormat("zh-CN", {
    timeZone: timezone,
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(ms));
  const get = (t: string) => p.find((x) => x.type === t)?.value || "";
  return `${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}
