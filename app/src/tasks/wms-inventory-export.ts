// 任务：内库库存文件更新
// WMS 库存导出（按库位查询 → 导出 → 按筛选范围 → 任务中心等待 → 下载 xlsx）
// → 内库上传 API（GET 版本 → POST 上传 + revision）→ 上传成功后删除本地临时文件。
// 参考隔壁项目 WavePlaning@DSH/wms/project 的 Playwright 流程与任务中心适配。
import fs from "node:fs";
import path from "node:path";
import XLSX from "xlsx";
import type { Page } from "playwright-core";
import { AuthError, StepError } from "../run-context.ts";
import type { RunContext } from "../run-context.ts";
import { InventoryUploadError, getCurrentInventory, uploadInventoryFile } from "../inventory-api.ts";
import type { InventoryApiOptions, InventoryReceipt } from "../inventory-api.ts";
import type { TaskDefinition } from "./types.ts";

const SELECTORS = {
  exportButton: 'button:has-text("导出")',
  exportMenuItem: "li.ak-dropdown-item",
  libraryTab: ".el-tabs__item",
  loadingMask: ".el-loading-mask:visible",
  taskCenterTrigger: "i.xl_tab_download.user-operation-icon.el-popover__reference",
  taskPopover: ".task-popover:visible",
  taskItem: ".task-popover:visible .task-item",
  taskItemDesc: ".desc",
  taskItemTime: ".time",
  taskItemStatus: ".status-btn .left",
  taskItemIcon: ".status-btn .left i",
  taskItemDownload: ".status-btn .right button",
};

const INVENTORY_PREFIX = "ProductInventory_";
const TASK_POLL_INTERVAL_MS = 2000;
const TASK_WAIT_TIMEOUT_MS = 10 * 60_000;

interface TaskCenterItem {
  filename: string;
  created_at: string;
  status: string;
  icon_class: string;
  downloadable: boolean;
  key: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitNoLoading(page: Page, timeout = 60_000): Promise<void> {
  try {
    await page.locator(SELECTORS.loadingMask).waitFor({ state: "hidden", timeout });
  } catch {
    /* 加载遮罩可能不存在 */
  }
}

function exportButton(page: Page) {
  return page.locator(SELECTORS.exportButton).filter({ hasText: /^导出$/ }).first();
}

/** 打开页面并确认登录态；登录失效抛 AuthError，交给系统进入「待人工处理」 */
async function openWmsPage(ctx: RunContext, url: string): Promise<Page> {
  const page = await ctx.openPersistentProfile(ctx.config.wms.profileDir);
  ctx.log("wms", `打开 WMS 页面：${url}`);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await waitNoLoading(page, 30_000);
  await page.waitForTimeout(3000);

  // 登录判断以页面骨架（库位查询 tab）为准：导出按钮只在“按库位查询” tab 下出现
  try {
    await page
      .locator(SELECTORS.libraryTab)
      .filter({ hasText: "按库位查询" })
      .first()
      .waitFor({ state: "visible", timeout: 30_000 });
  } catch {
    const title = await page.title().catch(() => "");
    throw new AuthError(
      `WMS 未登录或页面未就绪（${page.url()}，${title}）。请在 app 目录运行 node scripts/wms-login.mjs 完成登录后恢复运行`,
    );
  }
  return page;
}

async function selectLibraryTab(page: Page): Promise<void> {
  const tab = page.locator(SELECTORS.libraryTab).filter({ hasText: "按库位查询" }).first();
  await tab.waitFor({ state: "visible", timeout: 30_000 });
  // WMS 是 SPA：等首屏渲染稳定后再切换；「导出」按钮只在按库位查询下出现，作为切换成功的标志
  await page.waitForTimeout(2500);
  for (let attempt = 0; attempt < 3; attempt++) {
    await tab.click();
    await page.waitForTimeout(1500);
    await waitNoLoading(page, 90_000);
    try {
      await exportButton(page).waitFor({ state: "visible", timeout: 20_000 });
      // 等表格真正有数据行，避免在数据未渲染完时提交导出
      await page
        .waitForFunction(
          () => {
            const rows = document.querySelectorAll(
              ".vxe-table--body tbody tr, .el-table__body tbody tr",
            );
            return rows.length > 0;
          },
          null,
          { timeout: 60_000 },
        )
        .catch(() => {});
      await page.waitForTimeout(1500);
      const activeTabs = await page.locator(".el-tabs__item.is-active").allTextContents();
      if (!activeTabs.some((text) => text.includes("按库位查询"))) {
        await page.waitForTimeout(2000);
        continue;
      }
      return;
    } catch {
      await page.waitForTimeout(2500);
    }
  }
  throw new StepError("切换到「按库位查询」失败（未出现导出按钮）", true);
}

async function openTaskCenter(page: Page): Promise<void> {
  const popover = page.locator(SELECTORS.taskPopover);
  if (await popover.isVisible().catch(() => false)) return;
  const trigger = page.locator(SELECTORS.taskCenterTrigger);
  await trigger.waitFor({ state: "visible", timeout: 20_000 });
  await trigger.click();
  await popover.waitFor({ state: "visible", timeout: 20_000 });
}

async function closeTaskCenter(page: Page): Promise<void> {
  const popover = page.locator(SELECTORS.taskPopover);
  if (!(await popover.isVisible().catch(() => false))) return;
  await page.locator(SELECTORS.taskCenterTrigger).click();
  await popover.waitFor({ state: "hidden", timeout: 15_000 }).catch(() => {});
}

async function readTaskCenter(page: Page): Promise<TaskCenterItem[]> {
  await openTaskCenter(page);
  let items: TaskCenterItem[] = [];
  try {
    await page
      .locator(`${SELECTORS.taskPopover} .el-loading-mask`)
      .waitFor({ state: "hidden", timeout: 10_000 })
      .catch(() => {});
    let previous: TaskCenterItem[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      const raw = (await page.locator(SELECTORS.taskItem).evaluateAll((rows: any[]) =>
        rows.map((row) => {
          const button = row.querySelector(".status-btn .right button");
          return {
            filename: (row.querySelector(".desc")?.textContent || "").trim(),
            created_at: (row.querySelector(".time")?.textContent || "").trim(),
            status: (row.querySelector(".status-btn .left")?.textContent || "").trim(),
            icon_class: row.querySelector(".status-btn .left i")?.className || "",
            downloadable: Boolean(button && !button.disabled),
          };
        }),
      )) as Omit<TaskCenterItem, "key">[];
      items = raw
        .filter((item) => item.filename || /xl_tip_error/i.test(item.icon_class))
        .map((item) => ({
          ...item,
          key: `${item.filename || "error"}\u0000${item.created_at}`,
        }));
      if (JSON.stringify(items) === JSON.stringify(previous) && attempt >= 1) break;
      previous = items;
      await sleep(350);
    }
  } finally {
    await closeTaskCenter(page).catch(() => {});
  }
  return items;
}

async function submitExport(page: Page): Promise<void> {
  const btn = exportButton(page);
  await btn.waitFor({ state: "visible", timeout: 20_000 });
  await btn.click();
  const option = page.locator(SELECTORS.exportMenuItem).filter({ hasText: "按筛选范围" }).first();
  await option.waitFor({ state: "visible", timeout: 15_000 });
  await option.click();
}

/** 对比导出前后任务中心，等到本次新出现的库存任务可下载 */
async function waitForExportTask(
  ctx: RunContext,
  page: Page,
  beforeKeys: Set<string>,
): Promise<TaskCenterItem> {
  const deadline = Date.now() + TASK_WAIT_TIMEOUT_MS;
  let lastStatus = "";
  while (Date.now() < deadline) {
    const items = await readTaskCenter(page);
    const newRows = items.filter((item) => !beforeKeys.has(item.key));
    // WMS 导出被限流 / 服务端失败时，任务中心会出现错误图标（可能没有文件名）
    const errorRow = newRows.find((item) => /xl_tip_error|失败|fail|error/i.test(`${item.icon_class} ${item.status}`));
    if (errorRow) {
      ctx.log("wms", `任务中心出现错误任务：${errorRow.filename || "（无文件名）"} @ ${errorRow.created_at}`);
      throw new StepError(
        `WMS 导出任务失败（该次导出可能被站点限流）。请稍后重试，任务中心错误记录时间：${errorRow.created_at}`,
        true,
      );
    }
    const fresh = newRows.filter(
      (item) => item.filename.startsWith(INVENTORY_PREFIX),
    );
    if (fresh.length > 1) {
      throw new StepError(
        `任务中心同时出现 ${fresh.length} 个新的库存导出任务，无法确认本次任务，已停止下载`,
        false,
      );
    }
    if (fresh.length === 1) {
      const item = fresh[0];
      const failed = /失败|fail|error/i.test(`${item.status} ${item.icon_class}`);
      if (failed) throw new StepError(`WMS 导出任务失败：${item.filename}（${item.status}）`, false);
      if (item.downloadable) return item;
      if (item.status !== lastStatus) {
        lastStatus = item.status;
        ctx.log("wms", `导出任务处理中：${item.filename}（${item.status || "等待中"}）`);
      }
    }
    await sleep(TASK_POLL_INTERVAL_MS);
  }
  throw new StepError("等待 WMS 库存导出任务超时（超过 10 分钟）", true);
}

async function downloadTask(page: Page, filename: string, targetPath: string): Promise<void> {
  await openTaskCenter(page);
  try {
    const row = page.locator(SELECTORS.taskItem).filter({ hasText: filename }).first();
    if ((await row.count()) !== 1) {
      throw new StepError(`无法在任务中心唯一定位导出任务：${filename}`, false);
    }
    const button = row.locator(SELECTORS.taskItemDownload);
    if ((await button.count()) !== 1 || (await button.isDisabled())) {
      throw new StepError(`导出任务下载按钮不可用：${filename}`, true);
    }
    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 120_000 }),
      button.click(),
    ]);
    await download.saveAs(targetPath);
  } finally {
    await closeTaskCenter(page).catch(() => {});
  }
}

/** 校验 Excel 是库存数据：表头含 sku / 库位，且至少 1 行数据 */
function validateInventoryWorkbook(filePath: string): { rows: number; sheet: string } {
  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.readFile(filePath, { cellDates: false });
  } catch (err) {
    throw new StepError(`Excel 读取失败：${(err as Error).message}`, false);
  }
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new StepError("库存 Excel 中没有工作表", false);
  const rows = XLSX.utils.sheet_to_json<any[]>(workbook.Sheets[sheetName], {
    header: 1,
    blankrows: false,
  });
  if (rows.length < 2) throw new StepError(`库存 Excel 没有数据行（${rows.length} 行）`, false);
  const header = (rows[0] || []).map((cell) => String(cell ?? ""));
  const hasSku = header.some((h) => /sku/i.test(h));
  const hasLocation = header.some((h) => /库位|location/i.test(h));
  if (!hasSku || !hasLocation) {
    throw new StepError(`库存 Excel 表头不符合预期：${header.join(" | ").slice(0, 200)}`, false);
  }
  return { rows: rows.length - 1, sheet: sheetName };
}

/** 内库上传配置：优先环境变量，其次 config/secrets.json（密钥不落日志） */
function resolveInventoryApi(ctx: RunContext): InventoryApiOptions {
  const url = process.env.INVENTORY_UPLOAD_URL || ctx.config.inventoryApi.url;
  const token = process.env.INVENTORY_UPLOAD_TOKEN || ctx.deps.secrets.inventoryUpload?.token || "";
  if (!url) {
    throw new StepError("未配置内库上传地址（INVENTORY_UPLOAD_URL / config.inventoryApi.url）", false);
  }
  if (!token) {
    throw new StepError(
      "未配置内库上传密钥：请设置环境变量 INVENTORY_UPLOAD_TOKEN，或写入 config/secrets.json 的 inventoryUpload.token",
      false,
    );
  }
  return {
    url,
    token,
    requestTimeoutMs: ctx.config.inventoryApi.requestTimeoutMs,
    uploadTimeoutMs: ctx.config.inventoryApi.uploadTimeoutMs,
  };
}

/** 上传响应异常时先核对内库版本，避免把「已成功但响应丢失」当成失败重复上传 */
async function reconcileUpload(
  api: InventoryApiOptions,
  baseRevision: number,
  expectedRows: number,
): Promise<InventoryReceipt | null> {
  try {
    const summary = await getCurrentInventory(api);
    const rowsMatch = summary.rows === undefined || summary.rows === expectedRows;
    if (summary.revision > baseRevision && rowsMatch) {
      return { ...summary, ok: true, rows: summary.rows ?? expectedRows } as InventoryReceipt;
    }
  } catch {
    /* 核对失败：按未知处理 */
  }
  return null;
}

async function uploadToInventory(
  ctx: RunContext,
  api: InventoryApiOptions,
  filePath: string,
  expectedRows: number,
  initial: { warehouse: string; revision: number; rows?: number },
): Promise<InventoryReceipt> {
  let summary = initial;
  const baseRevision = summary.revision;
  ctx.log("inventory", `内库当前：仓库 ${summary.warehouse} · 版本 ${summary.revision}${summary.rows != null ? ` · ${summary.rows} 行` : ""}`);

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const receipt = await uploadInventoryFile(filePath, api, summary.revision);
      if (receipt.rows != null && receipt.rows !== expectedRows) {
        ctx.log("inventory", `提示：内库回执行数 ${receipt.rows} 与本地文件行数 ${expectedRows} 不一致（以内库回执为准）`);
      }
      return receipt;
    } catch (err) {
      if (err instanceof InventoryUploadError) {
        if (err.status === 409) {
          ctx.log("inventory", `内库版本冲突，重新读取版本后重试（第 ${attempt} 次）`);
          summary = await getCurrentInventory(api);
          continue;
        }
        if (err.status === 429) {
          ctx.log("inventory", "内库正在处理另一份上传，30 秒后重试");
          await sleep(30_000);
          summary = await getCurrentInventory(api);
          continue;
        }
        if (err.status === 400 || err.status === 413) {
          throw new StepError(`内库拒绝库存文件（HTTP ${err.status}）：${err.message}`, false);
        }
        if (err.status === 401 || err.status === 403) {
          throw new StepError(
            `内库上传鉴权失败（HTTP ${err.status}）：${err.message}。请检查 INVENTORY_UPLOAD_TOKEN`,
            false,
          );
        }
        if (err.status >= 500) {
          const reconciled = await reconcileUpload(api, baseRevision, expectedRows);
          if (reconciled) return reconciled;
          throw new StepError(`内库上传失败（HTTP ${err.status}）：${err.message}`, true);
        }
        throw new StepError(`内库上传失败（HTTP ${err.status}）：${err.message}`, true);
      }
      // 网络错误 / 超时：结果未知，先核对内库是否已更新
      const reconciled = await reconcileUpload(api, baseRevision, expectedRows);
      if (reconciled) {
        ctx.log("inventory", "上传响应异常，但内库版本已更新，按上传成功处理");
        return reconciled;
      }
      throw new StepError(`内库上传结果未知：${(err as Error).message}`, true);
    }
  }
  throw new StepError("内库库存版本连续冲突，请稍后重试", true);
}

export const wmsInventoryExport: TaskDefinition = {
  key: "wms-inventory-export",
  name: "内库库存文件更新",
  defaultSchedule: {
    kind: "cron",
    expression: "0 8 * * *", // 每天 08:00（时区取系统默认，可在控制台修改）
    misfire: "run_once",
    catchupWindowSeconds: 6 * 3600,
    overlap: "skip",
    jitterSeconds: 60,
    timeoutSeconds: 30 * 60,
    retry: { maxAttempts: 2, backoffSeconds: [600, 1800] },
  },
  async run(ctx: RunContext): Promise<void> {
    // 先把上传配置和接口可用性校验掉：没配密钥 / 接口未部署时快速失败，不做无意义的 WMS 导出
    const api = resolveInventoryApi(ctx);
    ctx.log("inventory", `内库接口：${api.url}`);
    let initialInventory: { warehouse: string; revision: number; rows?: number };
    try {
      initialInventory = await getCurrentInventory(api);
      ctx.log(
        "inventory",
        `内库接口可用：仓库 ${initialInventory.warehouse} · 版本 ${initialInventory.revision}${initialInventory.rows != null ? ` · ${initialInventory.rows} 行` : ""}`,
      );
    } catch (err) {
      if (err instanceof InventoryUploadError) {
        if (err.status === 404) {
          throw new StepError(
            "内库上传接口返回 404：目标环境可能尚未部署新版内库，或上传地址配置错误",
            false,
          );
        }
        if (err.status === 401 || err.status === 403) {
          throw new StepError(
            `内库接口鉴权失败（HTTP ${err.status}）：${err.message}。请检查 INVENTORY_UPLOAD_TOKEN / secrets 配置`,
            false,
          );
        }
        if (err.status === 503) {
          throw new StepError(`内库接口暂不可用（HTTP 503）：${err.message}。请确认内库服务端已配置上传密钥`, false);
        }
      }
      throw new StepError(`内库接口不可用：${(err as Error).message}`, true);
    }

    const page = await openWmsPage(ctx, ctx.config.wms.startUrl);
    await selectLibraryTab(page);
    ctx.log("wms", "已切换到「按库位查询」，等待数据加载完成");

    const before = await readTaskCenter(page);
    const beforeKeys = new Set(before.map((item) => item.key));
    ctx.log("wms", `导出前任务中心 ${before.length} 条记录`);

    await submitExport(page);
    ctx.log("wms", "已提交导出（按筛选范围），等待任务中心生成文件");

    const task = await waitForExportTask(ctx, page, beforeKeys);
    ctx.log("wms", `导出任务已可下载：${task.filename}`);

    const tempPath = path.join(ctx.tmpDir, task.filename.replace(/[\\/:*?"<>|]/g, "-"));
    await downloadTask(page, task.filename, tempPath);
    ctx.log("wms", `已下载临时文件：${task.filename}`);

    const { rows, sheet } = validateInventoryWorkbook(tempPath);
    ctx.log("wms", `库存 Excel 校验通过：${sheet}，${rows} 行`);

    ctx.log("inventory", "开始上传到内库系统");
    const receipt = await uploadToInventory(ctx, api, tempPath, rows, initialInventory);

    try {
      fs.rmSync(tempPath, { force: true });
      ctx.log("wms", `上传成功，已删除本地临时文件：${path.basename(tempPath)}`);
    } catch (err) {
      ctx.log("wms", `上传成功，但删除临时文件失败（不影响结果）：${(err as Error).message}`);
    }

    const rowCount = receipt.rows ?? rows;
    const summary = [
      `仓库 ${receipt.warehouse}`,
      `版本 ${receipt.revision}`,
      `${rowCount} 行`,
      receipt.skuCount != null ? `${receipt.skuCount} SKU` : "",
      receipt.locationCount != null ? `${receipt.locationCount} 库位` : "",
      receipt.totalStock != null ? `总库存 ${receipt.totalStock}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    ctx.notify("info", "内库库存文件更新完成", summary);
    ctx.log("inventory", `上传完成：${summary}`, { receipt });
  },
};
