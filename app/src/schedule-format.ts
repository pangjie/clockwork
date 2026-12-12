// 定时规则的中文展示（控制台 / API 共用）
import type { ScheduleRow } from "./types.ts";

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const UNIT_LABEL: Record<string, string> = { s: "秒", m: "分钟", h: "小时", d: "天" };

export function formatEvery(every: string | null | undefined): string {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(s|m|h|d)\s*$/i.exec(every || "");
  if (!m) return every || "—";
  return `每 ${Number(m[1])} ${UNIT_LABEL[m[2].toLowerCase()]}`;
}

export function formatScheduleRule(row: Pick<ScheduleRow, "kind" | "expression" | "every" | "timezone">): string {
  if (row.kind === "interval") {
    return `${formatEvery(row.every)}（${row.timezone}）`;
  }
  const parts = (row.expression || "").trim().split(/\s+/);
  if (parts.length !== 5) return `cron ${row.expression || "—"}（${row.timezone}）`;
  const [min, hour, dom, mon, dow] = parts;
  const isNum = (v: string) => /^\d+$/.test(v);
  if (isNum(min) && isNum(hour) && mon === "*") {
    const time = `${hour.padStart(2, "0")}:${min.padStart(2, "0")}`;
    if (dom === "*" && dow === "*") return `每天 ${time}（${row.timezone}）`;
    if (dom === "*" && isNum(dow) && Number(dow) < 7) return `${WEEKDAYS[Number(dow)]} ${time}（${row.timezone}）`;
    if (dow === "*" && isNum(dom)) return `每月 ${Number(dom)} 日 ${time}（${row.timezone}）`;
  }
  return `cron ${row.expression}（${row.timezone}）`;
}
