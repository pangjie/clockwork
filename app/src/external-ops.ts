// 外部操作账本：让「结果未知」有名字（评审 P0 补丁的最小实现）
// state: pending → submitted → confirmed；unknown 需人工 / 回查后处理
import crypto from "node:crypto";
import type { Db } from "./db.ts";

export type ExternalState = "pending" | "submitted" | "confirmed" | "unknown";

export function externalOpKey(workflowKey: string, name: string, renderedKey: string): string {
  return crypto
    .createHash("sha256")
    .update(`${workflowKey}|${name}|${renderedKey}`)
    .digest("hex");
}

export class ExternalOps {
  private db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  begin(runId: string, workflowKey: string, name: string, renderedKey: string): any {
    const key = externalOpKey(workflowKey, name, renderedKey);
    const existing = this.db.getExternalOp(key);
    if (existing) return { key, state: existing.state as ExternalState, existing: true, externalId: existing.external_id };
    this.db.upsertExternalOp(key, runId, name, "pending");
    return { key, state: "pending" as ExternalState, existing: false };
  }

  submitted(runId: string, workflowKey: string, name: string, renderedKey: string): void {
    const key = externalOpKey(workflowKey, name, renderedKey);
    this.db.upsertExternalOp(key, runId, name, "submitted");
  }

  confirm(runId: string, workflowKey: string, name: string, renderedKey: string, externalId: string): void {
    const key = externalOpKey(workflowKey, name, renderedKey);
    this.db.upsertExternalOp(key, runId, name, "confirmed", externalId);
  }

  markUnknown(runId: string, workflowKey: string, name: string, renderedKey: string, error: string): void {
    const key = externalOpKey(workflowKey, name, renderedKey);
    this.db.upsertExternalOp(key, runId, name, "unknown");
    const row = this.db.getExternalOp(key);
    if (row) this.db.db.prepare("UPDATE external_operations SET last_error=? WHERE op_key=?").run(error, key);
  }
}
