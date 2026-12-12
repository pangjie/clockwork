// 内库「当前库存」上传 API 客户端（按 docs/inventory-upload-api.md 约束实现）
// 流程：GET 读取当前版本 → POST multipart 上传文件 + revision → 校验回执
import { openAsBlob } from "node:fs";
import { basename } from "node:path";

export interface InventorySummary {
  warehouse: string;
  revision: number;
  rows?: number;
  skuCount?: number;
  locationCount?: number;
  totalStock?: number;
  importedAt?: string;
  importedBy?: string;
}

export interface InventoryReceipt extends InventorySummary {
  ok: true;
}

export class InventoryUploadError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "InventoryUploadError";
    this.status = status;
  }
}

export interface InventoryApiOptions {
  url: string;
  token: string;
  requestTimeoutMs?: number;
  uploadTimeoutMs?: number;
}

function headers(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

function validSummary(data: any): InventorySummary {
  if (!data || typeof data.warehouse !== "string" || !Number.isSafeInteger(data.revision) || data.revision < 0) {
    throw new Error("内库返回的库存摘要无效");
  }
  return data as InventorySummary;
}

async function checkResponse(response: Response): Promise<void> {
  if (response.ok) return;
  const details = await response.json().catch(() => null);
  throw new InventoryUploadError(response.status, details?.error ?? `HTTP ${response.status}`);
}

/** GET 当前库存摘要（仓库 / 版本 / 行数 / 更新时间） */
export async function getCurrentInventory(options: InventoryApiOptions): Promise<InventorySummary> {
  const response = await fetch(options.url, {
    headers: headers(options.token),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(options.requestTimeoutMs ?? 15_000),
  });
  await checkResponse(response);
  return validSummary(await response.json());
}

/** POST 上传库存 Excel：文件替换整个仓库的当前库存，必须带刚读到的 revision */
export async function uploadInventoryFile(
  filePath: string,
  options: InventoryApiOptions,
  revision: number,
): Promise<InventoryReceipt> {
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error("内库库存版本无效");

  const form = new FormData();
  form.set("revision", String(revision));
  form.set("file", await openAsBlob(filePath), basename(filePath));

  const response = await fetch(options.url, {
    method: "POST",
    headers: headers(options.token),
    body: form,
    redirect: "error",
    signal: AbortSignal.timeout(options.uploadTimeoutMs ?? 120_000),
  });
  await checkResponse(response);
  const receipt = (await response.json()) as InventoryReceipt;
  if (!receipt || receipt.ok !== true) throw new Error("内库上传回执无效（缺少 ok=true）");
  return receipt;
}
