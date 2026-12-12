# 配置说明（config/）

| 文件 | 作用 | 是否提交到 git |
|---|---|---|
| `config.json` | 端口、时区、并发、WMS 登录态、内库上传地址 | 是 |
| `secrets.json` | 内库上传密钥（权限必须 600） | **否**（已在 .gitignore） |

任务本身不在配置文件里：任务类型由 `src/tasks/` 注册（后台添加），控制台负责开关、定时配置、运行与查看。

## config.json

```jsonc
{
  "port": 4173,                 // 控制台端口
  "host": "127.0.0.1",          // 默认只监听本机
  "dataDir": "./data",          // 数据库 / WMS 登录态 / 临时文件
  "timezone": "America/New_York", // 默认时区（新任务与手动运行使用）
  "concurrency": 2,             // 同时运行的任务数
  "tickMs": 1000,               // 调度扫描间隔
  "graceSeconds": 300,          // 触发延迟容忍，超过才算「错过」
  "defaultRetentionDays": 30,   // 通用文件产物保留天数（本任务不产出库存文件）
  "runTmpTtlDays": 7,           // 崩溃遗留临时目录清理天数
  "browser": {
    "channel": "chrome",        // 使用系统 Google Chrome
    "headless": true,           // 无头；false 时执行会显示窗口
    "viewport": { "width": 1680, "height": 1000 },
    "locale": "zh-CN"
  },
  "wms": {
    "profileDir": "./data/wms-profile",   // WMS 登录态（Chrome 持久化 profile）
    "startUrl": "https://wms.xlwms.com/stock/sku"
  },
  "inventoryApi": {
    "url": "https://dldvn9qewx9fn.cloudfront.net/api/v1/imports/current-inventory",
    "requestTimeoutMs": 15000,  // GET 版本超时
    "uploadTimeoutMs": 120000   // POST 上传超时
  },
  "secretsFile": "./config/secrets.json"
}
```

### 内库上传密钥

内库 API 使用 Bearer 密钥，按优先级读取：

1. 环境变量 `INVENTORY_UPLOAD_TOKEN`
2. `config/secrets.json` → `inventoryUpload.token`

```json
{
  "inventoryUpload": { "token": "内库上传原始密钥" }
}
```

```bash
chmod 600 config/secrets.json
```

目标环境必须已部署包含 `/api/v1/imports/current-inventory` 的内库版本；未部署时任务会在开始前以 404 快速失败。
生产地址默认在 `inventoryApi.url`；本地联调可用环境变量 `INVENTORY_UPLOAD_URL` 覆盖（例如 `http://127.0.0.1:3000/api/v1/imports/current-inventory`）。

### WMS 登录态

WMS 使用真实浏览器登录，登录态保存在 `wms.profileDir` 的 Chrome profile 中：

```bash
cd app
node scripts/wms-login.mjs     # 弹出有头 Chrome，登录一次后回终端按回车
```

登录态失效时任务会进入「待处理」，控制台通知会提示重新登录；重新登录后点「恢复运行」即可。

### 时区与定时

- 每个任务可以单独设置时区与最大尝试次数（控制台「修改配置」里选）；
- 支持：每天 HH:MM、每周某天 HH:MM、每月某日 HH:MM、每隔 N 分钟/小时/天；
- 修改后立即重算下次运行时间，不需要重启服务。

### 调度默认策略

| 项 | 默认 |
|---|---|
| 错过后补跑 | 6 小时窗口内补一次 |
| 上一轮未结束 | 跳过本轮 |
| 抖动 | 0~60 秒随机，避免整点同时触发 |
| 单次超时 | 30 分钟 |
| 失败重试 | 最多 2 次（含首次，可在「修改配置」里改为 1~10） |
| 尝试退避 | 10 / 30 分钟（次数更多时按任务配置的退避表） |

## 内库上传接口约定（来自 API 文档）

- `GET` 同地址：读取 `warehouse / revision / rows / importedAt / importedBy`；首次无库存版本为 0；
- `POST`：multipart 表单，`file` 为整仓库存 Excel，`revision` 为刚读到的版本；
- 每次上传**替换整个仓库**的当前库存；
- `401/403` 密钥问题；`400/413` 文件问题；`409` 版本冲突；`429` 内库忙；`503` 内库密钥配置问题；
- 上传后超时/故障：先 `GET` 核对版本与行数，不盲目用新版本重传。

## 新增任务类型（后台添加）

1. 在 `src/tasks/` 新建任务模块，实现 `TaskDefinition`（`key`、`name`、`defaultSchedule`、`run(ctx)`）；
2. 在 `src/tasks/index.ts` 的 `tasks` 数组中登记；
3. 重启服务：启动时自动把新任务同步进数据库，控制台即出现该任务，并带上默认定时规则（之后可在控制台修改）。

任务实现里可以用的 `ctx` 能力见 `src/run-context.ts`：持久化浏览器（WMS）、普通站点登录、临时目录、通知、事件日志、超时取消等；外部系统调用封装见 `src/inventory-api.ts`。
