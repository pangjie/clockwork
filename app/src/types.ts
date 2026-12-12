// 心跳调度 Heartbeat · 领域类型（Mac Lite MVP）
// 说明：本文件只含类型，Node 26 原生类型擦除直接运行，无需编译。

export type ScheduleKind = "cron" | "interval";
export type Misfire = "skip" | "run_once" | "backfill";
export type Overlap = "skip" | "queue" | "replace";
export type RunStatus =
  | "queued"
  | "running"
  | "retrying"
  | "waiting_for_human"
  | "succeeded"
  | "failed"
  | "canceled";

export interface LoginConfig {
  path: string;
  usernameSelector: string;
  passwordSelector: string;
  submitSelector: string;
  successSelector: string;
  sessionFile: string;
}

export interface SiteConfig {
  name: string;
  baseUrl: string;
  credentialsKey: string;
  login: LoginConfig;
}

export interface Step {
  [key: string]: any;
}

export interface WorkflowConfig {
  key: string;
  name: string;
  recipe: "steps";
  steps: Step[];
  params?: Record<string, any>;
  windowMode?: "previous-day" | "current";
  retentionDays?: number;
  deleteAfterTransfer?: boolean;
  browser?: { headless?: boolean; viewport?: { width: number; height: number } };
}

export interface RetryConfig {
  maxAttempts: number; // 含首次
  backoffSeconds: number[];
}

export interface ScheduleConfig {
  kind: ScheduleKind;
  expression?: string; // cron，5 段
  every?: string; // interval，如 10h / 30m / 1d
  anchor?: string; // interval 锚点 ISO
  timezone?: string;
  misfire?: Misfire;
  catchupWindowSeconds?: number;
  overlap?: Overlap;
  jitterSeconds?: number;
  timeoutSeconds?: number;
  retry?: RetryConfig;
  enabled?: boolean;
}

export interface SeedWorkflow extends WorkflowConfig {
  schedule: ScheduleConfig;
}

export interface SeedFile {
  workflows: SeedWorkflow[];
}

export interface WmsConfig {
  profileDir: string;
  startUrl: string;
}

export interface InventoryApiConfig {
  url: string;
  requestTimeoutMs?: number;
  uploadTimeoutMs?: number;
}

export interface Secrets {
  inventoryUpload?: { token?: string };
  [key: string]: any;
}

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  timezone: string;
  concurrency: number;
  tickMs: number;
  graceSeconds: number;
  defaultRetentionDays: number;
  runTmpTtlDays: number;
  browser: {
    channel: string;
    headless: boolean;
    viewport: { width: number; height: number };
    locale: string;
  };
  sites: Record<string, SiteConfig>;
  wms: WmsConfig;
  inventoryApi: InventoryApiConfig;
  seedFile: string | null; // 仅测试 / 迁移用；生产任务由代码注册
  secretsFile: string;
  appRoot: string;
}

export interface WindowInfo {
  date: string; // YYYY-MM-DD（业务日期，按日程时区）
  stamp: string; // YYYY-MM-DDTHH:mm
  occurrenceAt: string; // ISO
  mode: "previous-day" | "current";
}

export interface WorkflowRow {
  id: string;
  key: string;
  name: string;
  recipe: string;
  steps_json: string;
  params_json: string;
  window_mode: string;
  retention_days: number;
  delete_after_transfer: number;
  browser_json: string;
  enabled: number;
  created_at: string;
}

export interface ScheduleRow {
  id: string;
  workflow_id: string;
  kind: ScheduleKind;
  expression: string | null;
  every: string | null;
  anchor_at: string | null;
  timezone: string;
  misfire: Misfire;
  catchup_window_s: number;
  overlap: Overlap;
  jitter_s: number;
  timeout_s: number;
  retry_json: string;
  enabled: number;
  next_run_at: string;
  lease_until: string | null;
  created_at: string;
}

export interface RunRow {
  id: string;
  schedule_id: string;
  workflow_id: string;
  occurrence_at: string;
  idempotency_key: string;
  trigger: "schedule" | "manual";
  status: RunStatus;
  attempt_count: number;
  max_attempts: number;
  not_before: string | null;
  started_at: string | null;
  finished_at: string | null;
  next_attempt_at: string | null;
  error_class: string | null;
  error_message: string | null;
  worker: string | null;
  lease_until: string | null;
  heartbeat_at: string | null;
  created_at: string;
}

export interface ArtifactRow {
  id: string;
  run_id: string;
  kind: string;
  name: string;
  path: string;
  size_bytes: number;
  sha256: string;
  retention_until: string | null;
  deleted_at: string | null;
  created_at: string;
}

export interface RunEventRow {
  id: number;
  run_id: string;
  at: string;
  type: string;
  message: string;
  data_json: string | null;
}

export interface NotificationRow {
  id: number;
  level: "info" | "warn" | "error";
  title: string;
  body: string;
  run_id: string | null;
  read: number;
  created_at: string;
}
