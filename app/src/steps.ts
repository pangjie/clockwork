// 步骤引擎：用 JSON 步骤描述网页操作，让新增站点尽量不用改代码
import fs from "node:fs";
import path from "node:path";
import { RunContext, StepError, AuthError } from "./run-context.ts";
import type { Step } from "./types.ts";

export function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, "-").slice(0, 180) || "file";
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = false;
      } else cur += ch;
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n") {
      row.push(cur);
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      cur = "";
    } else if (ch !== "\r") cur += ch;
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    if (row.some((c) => c.trim() !== "")) rows.push(row);
  }
  return rows;
}

function joinUrl(baseUrl: string, p: string): string {
  return baseUrl.replace(/\/$/, "") + (p.startsWith("/") ? p : "/" + p);
}

async function doLogin(ctx: RunContext, siteName: string): Promise<void> {
  const site = ctx.config.sites[siteName];
  if (!site) throw new StepError(`站点未配置：${siteName}`, false);
  const page = await ctx.openSite(siteName);
  await page.goto(joinUrl(site.baseUrl, site.login.path), { waitUntil: "domcontentloaded" });

  // 会话复用：登录页会自动跳转 dashboard
  const loggedIn = await page.locator(site.login.successSelector).count().catch(() => 0);
  if (loggedIn > 0) {
    ctx.log("login", `站点 ${siteName} 会话有效（复用 storage_state）`, { site: siteName });
    return;
  }
  const cred = ctx.deps.secrets[site.credentialsKey];
  if (!cred) {
    throw new StepError(`缺少凭据：config/secrets.json → ${site.credentialsKey}`, false);
  }
  await page.fill(site.login.usernameSelector, cred.username);
  await page.fill(site.login.passwordSelector, cred.password);
  await page.click(site.login.submitSelector);
  try {
    await page.waitForSelector(site.login.successSelector, { timeout: 20_000 });
  } catch {
    throw new AuthError(`登录 ${siteName} 失败：等待 ${site.login.successSelector} 超时（可能需要人工处理）`);
  }
  ctx.log("login", `登录 ${siteName} 成功`, { site: siteName });
}

async function waitForText(ctx: RunContext, arg: any): Promise<void> {
  const selector = ctx.render(arg.selector);
  const contains = ctx.render(arg.contains || "");
  const timeout = Number(arg.timeoutMs || 20_000);
  await ctx.page.waitForFunction(
    (p: { selector: string; contains: string }) => {
      const el = document.querySelector(p.selector);
      return !!el && (el.textContent || "").includes(p.contains);
    },
    { selector, contains },
    { timeout },
  );
}

async function downloadFile(ctx: RunContext, arg: any): Promise<void> {
  const retain = Boolean(arg.retain);
  const dir = retain ? ctx.artifactDir : ctx.tmpDir;
  const name = sanitizeFilename(ctx.render(arg.saveAs || "download.bin"));
  const target = path.join(dir, name);
  const trigger = ctx.render(arg.trigger);
  const [download] = await Promise.all([
    ctx.page.waitForEvent("download", { timeout: Number(arg.timeoutMs || 60_000) }),
    ctx.page.click(trigger),
  ]);
  await download.saveAs(target);
  ctx.recordFile("download", target, { name, retain });
  if (arg.as) ctx.artifactPaths[arg.as] = target;
  ctx.log("download", `下载完成：${name}`, { file: target, retain });
}

async function assertCsv(ctx: RunContext, arg: any): Promise<void> {
  const file = ctx.render(arg.file);
  if (!fs.existsSync(file)) throw new StepError(`CSV 文件不存在：${file}`, false);
  const text = fs.readFileSync(file, "utf8");
  const rows = parseCsv(text);
  const dataRows = rows.slice(1);
  const minRows = Number(arg.minRows ?? 1);
  if (dataRows.length < minRows) {
    throw new StepError(`CSV 行数不足：${dataRows.length} < ${minRows}`, false);
  }
  if (arg.dateColumn !== undefined && arg.expectedValue) {
    const col = Number(arg.dateColumn);
    const expected = ctx.render(String(arg.expectedValue));
    for (const [i, row] of dataRows.entries()) {
      if ((row[col] || "").trim() !== expected) {
        throw new StepError(`CSV 第 ${i + 2} 行日期为「${row[col]}」，与业务窗口「${expected}」不一致`, false);
      }
    }
  }
  ctx.vars[arg.as || "csvRows"] = String(dataRows.length);
  ctx.log("assert", `CSV 校验通过：${dataRows.length} 行`, { file, rows: dataRows.length });
}

async function httpDownload(ctx: RunContext, arg: any): Promise<void> {
  const retain = Boolean(arg.retain);
  const dir = retain ? ctx.artifactDir : ctx.tmpDir;
  const name = sanitizeFilename(ctx.render(arg.saveAs || "download.bin"));
  const target = path.join(dir, name);
  const url = ctx.render(arg.url);
  const page = ctx.page;
  const response = await page.context().request.get(url, { timeout: Number(arg.timeoutMs || 60_000) });
  if (!response.ok()) throw new StepError(`HTTP 下载失败：${response.status()} ${url}`, response.status() >= 500);
  fs.writeFileSync(target, await response.body());
  ctx.recordFile("download", target, { name, retain });
  if (arg.as) ctx.artifactPaths[arg.as] = target;
  ctx.log("download", `HTTP 下载完成：${name}`, { url, file: target, retain });
}

export async function runStep(ctx: RunContext, name: string, arg: any): Promise<void> {
  switch (name) {
    case "login":
      return doLogin(ctx, String(arg));
    case "goto": {
      const url = ctx.render(arg);
      await ctx.page.goto(url, { waitUntil: "domcontentloaded" });
      ctx.log("goto", `打开页面 ${url}`);
      return;
    }
    case "fill": {
      const selector = ctx.render(arg.selector);
      const value = ctx.render(String(arg.value ?? ""));
      await ctx.page.fill(selector, value);
      ctx.log("fill", `填写 ${selector}`, { selector });
      return;
    }
    case "click": {
      const selector = ctx.render(typeof arg === "string" ? arg : arg.selector);
      await ctx.page.click(selector);
      ctx.log("click", `点击 ${selector}`, { selector });
      return;
    }
    case "waitFor": {
      const selector = ctx.render(typeof arg === "string" ? arg : arg.selector);
      await ctx.page.waitForSelector(selector, { timeout: Number((arg && arg.timeoutMs) || 20_000) });
      return;
    }
    case "waitForText":
      await waitForText(ctx, arg);
      return;
    case "download":
      return downloadFile(ctx, arg);
    case "httpDownload":
      return httpDownload(ctx, arg);
    case "upload": {
      const selector = ctx.render(arg.selector);
      const file = ctx.render(arg.path);
      if (!fs.existsSync(file)) throw new StepError(`待上传文件不存在：${file}`, false);
      await ctx.page.setInputFiles(selector, file);
      ctx.log("upload", `上传 ${path.basename(file)} → ${selector}`, { file, selector });
      return;
    }
    case "assertCsv":
      return assertCsv(ctx, arg);
    case "assertText": {
      const value = ctx.render(arg.value);
      const re = new RegExp(arg.matches);
      const m = re.exec(value);
      if (!m) throw new StepError(`文本断言失败：/${arg.matches}/ 不匹配「${value.slice(0, 200)}」`, false);
      ctx.vars[arg.as || "match"] = m[1] ?? m[0];
      ctx.log("assert", `文本断言通过：${m[1] ?? m[0]}`, { pattern: arg.matches });
      return;
    }
    case "extract": {
      const selector = ctx.render(arg.selector);
      const text = (await ctx.page.textContent(selector))?.trim() ?? "";
      ctx.vars[arg.as || "extracted"] = text;
      ctx.log("extract", `读取 ${selector}：${text.slice(0, 120)}`);
      return;
    }
    case "screenshot": {
      const name = sanitizeFilename(ctx.render(arg.name || `screenshot-${Date.now()}.png`));
      const file = path.join(ctx.artifactDir, name);
      await ctx.page.screenshot({ path: file, fullPage: Boolean(arg.fullPage) });
      ctx.recordFile("screenshot", file, { name, retain: arg.retain !== false });
      return;
    }
    case "externalBegin": {
      const key = ctx.render(arg.key);
      const res = ctx.externalOps.begin(ctx.run.id, ctx.workflow.key, arg.name, key);
      ctx.vars[arg.as || "externalState"] = res.state;
      if (res.state === "confirmed") {
        ctx.log("external", `外部操作「${arg.name}」已确认（op_key 命中），跳过剩余步骤`);
        ctx.skipRest = true;
        return;
      }
      if (res.state === "submitted" || res.state === "unknown") {
        ctx.log("external", `外部操作「${arg.name}」状态=${res.state}：不自动重提，仅继续回查（依赖站点幂等）`, {
          state: res.state,
        });
      } else {
        ctx.log("external", `外部操作「${arg.name}」→ pending`, { key: res.key });
      }
      return;
    }
    case "externalSubmitted": {
      const key = ctx.render(arg.key);
      ctx.externalOps.submitted(ctx.run.id, ctx.workflow.key, arg.name, key);
      ctx.log("external", `外部操作「${arg.name}」→ submitted`);
      return;
    }
    case "externalConfirm": {
      const key = ctx.render(arg.key);
      const externalId = ctx.render(arg.externalId ?? "");
      ctx.externalOps.confirm(ctx.run.id, ctx.workflow.key, arg.name, key, externalId);
      ctx.log("external", `外部操作「${arg.name}」→ confirmed`, { externalId });
      return;
    }
    case "deleteFile": {
      const file = ctx.render(arg);
      const dataDir = ctx.config.dataDir;
      if (!path.resolve(file).startsWith(path.resolve(dataDir))) {
        throw new StepError(`拒绝删除数据目录之外的文件：${file}`, false);
      }
      if (fs.existsSync(file)) fs.rmSync(file, { force: true });
      for (const [k, v] of Object.entries(ctx.artifactPaths)) {
        if (path.resolve(v) === path.resolve(file)) delete ctx.artifactPaths[k];
      }
      ctx.log("delete", `已删除传输临时文件：${path.basename(file)}`);
      return;
    }
    case "notify": {
      ctx.notify(arg.level || "info", ctx.render(arg.title || "任务通知"), ctx.render(arg.message || ""));
      return;
    }
    case "sleep": {
      await new Promise((r) => setTimeout(r, Number(arg.ms || 1000)));
      return;
    }
    case "log": {
      ctx.log("log", ctx.render(arg.message || arg));
      return;
    }
    default:
      throw new StepError(`未知步骤：${name}`, false);
  }
}

export async function executeWorkflow(ctx: RunContext): Promise<void> {
  const steps: Step[] = JSON.parse(ctx.workflow.steps_json || "[]");
  ctx.log("start", `开始执行「${ctx.workflow.name}」：${steps.length} 个步骤`, {
    workflow: ctx.workflow.key,
    trigger: ctx.run.trigger,
    window: ctx.window,
  });
  for (let i = 0; i < steps.length; i++) {
    if (ctx.skipRest) {
      ctx.log("skip", `外部操作已确认，跳过剩余 ${steps.length - i} 个步骤`);
      break;
    }
    ctx.checkAbort();
    const step = steps[i];
    const name = Object.keys(step)[0];
    const arg = step[name];
    ctx.log("step", `步骤 ${i + 1}/${steps.length} · ${name}`, { step: name });
    try {
      await runStep(ctx, name, arg);
    } catch (err) {
      if (err instanceof AuthError || err instanceof StepError) throw err;
      const msg = (err as Error).message || String(err);
      // Playwright 的超时 / 网络错误默认按可重试处理
      const retryable = /Timeout|timeout|net::|ECONN|Target closed|Navigation failed/i.test(msg);
      throw new StepError(`步骤「${name}」失败：${msg}`, retryable);
    }
  }
  ctx.log("done", "全部步骤执行完成");
}
