// 配置加载：config/config.json + config/secrets.json（后者 600 权限，不进 git）
import fs from "node:fs";
import path from "node:path";
import type { AppConfig, SiteConfig } from "./types.ts";

export const APP_ROOT = path.resolve(import.meta.dirname, "..");

const DEFAULTS: AppConfig = {
  port: 4173,
  host: "127.0.0.1",
  dataDir: "./data",
  timezone: "America/New_York",
  concurrency: 2,
  tickMs: 1000,
  graceSeconds: 300,
  defaultRetentionDays: 30,
  runTmpTtlDays: 7,
  browser: {
    channel: "chrome",
    headless: true,
    viewport: { width: 1440, height: 900 },
    locale: "zh-CN",
  },
  sites: {},
  wms: {
    profileDir: "./data/wms-profile",
    startUrl: "https://wms.xlwms.com/stock/sku",
  },
  inventoryApi: {
    url: "https://dldvn9qewx9fn.cloudfront.net/api/v1/imports/current-inventory",
    requestTimeoutMs: 15_000,
    uploadTimeoutMs: 120_000,
  },
  seedFile: null,
  secretsFile: "./config/secrets.json",
  appRoot: APP_ROOT,
};

export function loadConfig(): AppConfig {
  const configPath = process.env.HEARTBEAT_CONFIG
    ? path.resolve(process.env.HEARTBEAT_CONFIG)
    : path.join(APP_ROOT, "config", "config.json");

  let raw: any = {};
  if (fs.existsSync(configPath)) {
    raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  }
  const cfg: AppConfig = {
    ...DEFAULTS,
    ...raw,
    browser: { ...DEFAULTS.browser, ...(raw.browser || {}) },
    sites: (raw.sites || {}) as Record<string, SiteConfig>,
    wms: { ...DEFAULTS.wms, ...(raw.wms || {}) },
    inventoryApi: { ...DEFAULTS.inventoryApi, ...(raw.inventoryApi || {}) },
    appRoot: APP_ROOT,
  };

  // 测试 / 运行期覆盖
  if (process.env.HEARTBEAT_PORT) cfg.port = Number(process.env.HEARTBEAT_PORT);
  if (process.env.HEARTBEAT_DATA_DIR) cfg.dataDir = process.env.HEARTBEAT_DATA_DIR;
  cfg.dataDir = path.resolve(APP_ROOT, cfg.dataDir);
  cfg.seedFile = cfg.seedFile ? path.resolve(APP_ROOT, cfg.seedFile) : null;
  cfg.secretsFile = path.resolve(APP_ROOT, cfg.secretsFile);
  cfg.wms.profileDir = path.resolve(APP_ROOT, cfg.wms.profileDir);

  // 站点 baseUrl 支持 {{port}} 占位（默认指向本机演示站点）
  for (const site of Object.values(cfg.sites)) {
    if (site && typeof site.baseUrl === "string") {
      site.baseUrl = site.baseUrl.replace(/\{\{port\}\}/g, String(cfg.port));
    }
  }

  fs.mkdirSync(cfg.dataDir, { recursive: true });
  for (const sub of ["artifacts", "tmp", "sessions", "logs"]) {
    fs.mkdirSync(path.join(cfg.dataDir, sub), { recursive: true });
  }
  return cfg;
}

export function loadSecrets(config: AppConfig): import("./types.ts").Secrets {
  if (!fs.existsSync(config.secretsFile)) {
    return {};
  }
  try {
    const mode = fs.statSync(config.secretsFile).mode & 0o777;
    if (mode & 0o077) {
      console.warn(`[config] 警告：${config.secretsFile} 权限为 ${mode.toString(8)}，建议 chmod 600`);
    }
    return JSON.parse(fs.readFileSync(config.secretsFile, "utf8"));
  } catch (err) {
    console.warn("[config] 读取 secrets 失败：", (err as Error).message);
    return {};
  }
}
