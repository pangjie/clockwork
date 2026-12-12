# 定时任务 · 运行说明

本机 Mac 上运行的定时任务服务：按设定的时间自动操作 WMS 网页导出库存，校验后**上传到内库系统**，上传成功后删除本地临时文件。

当前任务：**内库库存文件更新**（每天定时执行，可开关、可改时间/频率）。

---

## 1. 启动前配置上传密钥

内库上传 API 需要 Bearer 密钥，并且目标内库环境必须已经部署包含
`/api/v1/imports/current-inventory` 的版本（未部署时接口返回 404）。二选一配置密钥：

**方式 A（推荐）**：写入 `config/secrets.json`（权限 600，不进 git）：

```json
{ "inventoryUpload": { "token": "内库上传原始密钥" } }
```

```bash
chmod 600 config/secrets.json
```

**方式 B**：设置环境变量（适合 launchd / 临时运行）：

```bash
export INVENTORY_UPLOAD_TOKEN='内库上传原始密钥'
# 可选：覆盖上传地址（默认生产地址在 config.json → inventoryApi.url）
export INVENTORY_UPLOAD_URL='https://dldvn9qewx9fn.cloudfront.net/api/v1/imports/current-inventory'
```

> 密钥不要提交到 git，也不会写入运行日志。没有配置密钥时，任务会在开始前快速失败并提示。

---

## 2. 启动

前置：macOS、Google Chrome、Node.js ≥ 22。

```bash
cd /Users/jp/Documents/定时任务系统/app
pnpm install
pnpm start          # 打开 http://127.0.0.1:4173
```

首次使用或 WMS 登录失效时：

```bash
node scripts/wms-login.mjs   # 弹出有头 Chrome，登录 WMS，回车保存登录态
```

---

## 3. 任务与配置

控制台只有：**任务**、**运行记录**、**通知**。

每个任务可以：

- **开关**：关闭后不再按计划触发（不影响手动运行）；
- **立即运行**：立刻执行一次；
- **修改配置**：
  - 执行方式：每天 / 每周 / 每月 / 每隔 N 分钟·小时·天；
  - 时间 / 星期 / 日期 / 间隔；
  - 时区（America/New_York、Asia/Shanghai、America/Los_Angeles、UTC）；
  - 最大尝试次数：默认 2（含首次），可改 1–10；只影响之后新建的运行；
  - 启用开关。

保存后立即重算下次运行，无需重启。任务类型由后台代码注册（`src/tasks/`），控制台不提供“新建任务”入口。

---

## 4. 当前任务：内库库存文件更新

**流程**（全自动）：

1. 用本地保存的 WMS 登录态打开 `https://wms.xlwms.com/stock/sku`；
2. 切换到「按库位查询」，等待库存数据加载完成；
3. 点击「导出」→ 选择「按筛选范围」；
4. 通过右上角「任务中心」识别本次新生成的 `ProductInventory_*.xlsx`；
5. 等任务完成并下载到本次运行的临时目录；
6. 校验 Excel：首张工作表、表头含 sku / 库位、至少 1 行数据；
7. 调用内库 API：
   - `GET` 当前库存（仓库、版本 revision）；
   - `POST multipart` 上传文件 + revision（`Authorization: Bearer <密钥>`）；
8. 内库返回成功回执后，**立即删除本地临时文件**；
9. 页面通知显示：仓库、版本、行数、SKU 数、库位数、总库存。

**不再保存库存文件到本地**，也没有“导出/库存”目录；运行记录里只有事件和上传回执。

**失败处理**：

- 上传密钥缺失 → 任务开始前失败并提示配置；
- `401/403` → 密钥错误；`400/413` → 文件或格式问题；
- `409` 版本冲突 → 自动重新读取版本后重试（最多 3 次）；
- `429` 内库正在处理另一份上传 → 30 秒后重试；
- `5xx / 网络超时` → 先 `GET` 核对内库版本是否已更新：已更新按成功处理，未更新按失败重试；
- WMS 登录失效 → 任务进入「待处理」，重新登录后点「已处理，恢复运行」；
- 导出任务超时（10 分钟）/ 失败 → 任务失败并保留截图。

---

## 5. 测试

```bash
pnpm test
```

覆盖：时间 / 定时规则、调度器（错过补跑、重叠、抖动、CAS）、步骤任务端到端、定时规则展示、内库上传 API 客户端（本地 mock：GET 版本 / POST multipart / 401）。

真实 WMS + 内库上传依赖登录态和外网上传密钥，不放入自动化测试；部署后请手动点一次「立即运行」确认。

---

## 6. 目录结构

```
app/
├─ src/
│  ├─ tasks/
│  │  ├─ wms-inventory-export.ts  # 内库库存文件更新（WMS 导出 → 内库上传）
│  │  └─ index.ts                 # 任务注册表
│  ├─ inventory-api.ts            # 内库上传 API 客户端（GET 版本 / POST 文件）
│  ├─ scheduler.ts                # cron / 间隔 / 补跑 / 重叠 / 抖动
│  ├─ runner.ts                   # 执行队列（并发 2）、超时、重试、人工处理
│  ├─ run-context.ts              # 运行上下文：浏览器、临时文件、事件、通知
│  ├─ browser.ts                  # Playwright + Chrome + WMS 登录态锁
│  ├─ api.ts / app.ts / main.ts   # HTTP API 与进程入口
│  ├─ db.ts / time.ts / seed.ts   # SQLite、时间计算、任务同步
│  └─ steps.ts / demo.ts          # 步骤引擎与演示站点（测试用）
├─ config/                        # config.json / secrets.json / 说明
├─ public/                        # 控制台
├─ scripts/
│  ├─ wms-login.mjs               # 维护 WMS 登录态
│  └─ launchd/install.sh          # 开机自启 / 崩溃自动拉起
├─ test/                          # 测试与 fixtures
└─ data/                          # 数据库、WMS 登录态、临时文件
```

---

## 7. 常驻运行（Mac）

Mac 休眠时任务不会执行。长期运行：

```bash
bash scripts/launchd/install.sh      # 登录自启 + 崩溃拉起
tail -f data/logs/heartbeat.out.log  # 查看日志
```

建议接电源并关闭休眠：

```bash
sudo pmset -a sleep 0
```

上传密钥推荐放在 `config/secrets.json`（launchd 无需额外配置环境变量）。

---

## 8. HTTP API（控制台同源使用）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/status` | 当前状态、下次运行、运行中数量、未读通知 |
| GET | `/api/tasks` | 任务 + 定时规则 + 上次结果 |
| PUT | `/api/schedules/:id` | 修改配置（定时方式 / 时区 / 启用 / 最大尝试次数） |
| POST | `/api/schedules/:id/run-now` | 立即运行 |
| POST | `/api/schedules/:id/pause` / `resume` | 暂停 / 恢复 |
| GET | `/api/runs?limit=30` | 运行记录 |
| GET | `/api/runs/:id` | 运行详情（事件 + 文件） |
| POST | `/api/runs/:id/cancel` / `resume` / `retry` | 取消 / 恢复 / 再运行 |
| GET | `/api/notifications` | 通知 |
| GET | `/api/artifacts` | 通用文件接口（本任务不产出本地库存文件） |

---

## 9. 数据与安全

- `data/wms-profile/` 是 WMS 登录态（含 cookie），**不要打包或上传**；迁移机器时重新登录一次即可；
- 上传密钥只存在 `config/secrets.json` 或环境变量，不写日志、不进 git；
- 数据库 `data/heartbeat.db` 保存任务 / 运行 / 通知；
- 库存文件上传成功后即删除，本地不保留；
- 服务只监听 `127.0.0.1`，本机使用；如需局域网访问请先加鉴权。

---

## 10. 故障排查

| 现象 | 处理 |
|---|---|
| 任务提示未配置内库上传密钥 | 在 `config/secrets.json` 写入 `inventoryUpload.token`，或设置 `INVENTORY_UPLOAD_TOKEN` |
| 任务 0.3 秒失败：内库上传接口返回 404 | 目标内库环境尚未部署新版接口，或上传地址错误；需要在内库项目部署对应版本，或修改 `inventoryApi.url` |
| 上传 401/403 | 密钥错误或未生效；检查环境变量 / secrets 文件后重跑 |
| 上传 409 版本冲突 | 任务会自动重读版本重试；连续冲突会失败并提示稍后重试 |
| 上传 429 | 内库正在处理另一份上传，任务 30 秒后自动重试 |
| 上传 413 | 文件超过内库限制（16 MiB / 解压 48 MiB / 10 万行），需减少内容后重试 |
| 上传 5xx / 超时 | 任务会自动 GET 核对版本；若已更新视为成功，不再重复上传 |
| 任务开始前就失败 | 这是有意的预检：密钥缺失 / 接口 404/401/503 时快速失败，不做无意义的 WMS 导出 |
| WMS 未登录 / 任务待处理 | `node scripts/wms-login.mjs`，然后点「已处理，恢复运行」 |
| 一直等不到导出任务 | 看 WMS 任务中心是否有「导出中/队列」；最多等 10 分钟 |
| 「WMS 浏览器登录会话正在被另一个运行占用」 | 等当前运行结束；异常退出 30 分钟后锁自动失效，或删除 `data/.wms-profile.lock` |
| 「未出现导出按钮 / 库区列」 | WMS 页面结构可能变化，需要更新 `src/tasks/wms-inventory-export.ts` 的 `SELECTORS` |

---

## 11. 已知边界

- 单进程 Mac 版本，并发 2，本机排队执行；
- 内库上传是整仓替换：每次上传都会替换内库当前库存，依赖 `revision` 防止并发覆盖；
- 上传结果若未知，任务只做一次版本核对，不会盲目重传；
- 任务类型用代码注册，控制台只做开关 / 配置 / 运行 / 查看；
- WMS 登录需要人工维护；页面改版时需要更新选择器。
