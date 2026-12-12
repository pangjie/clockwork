# -*- coding: utf-8 -*-
"""图 01 · 系统全景架构"""
from figkit import Fig


def build():
    f = Fig(
        num=1,
        kicker="总览 · SYSTEM OVERVIEW",
        title="系统全景架构：控制面 / 执行面 / 数据面",
        sub="控制面只负责“何时做、做没做”，执行面只负责“把网页操作做对”，数据面负责状态与证据。"
        "三者通过队列与状态解耦，因此 Worker 可以随时增删、崩溃重来，而不会重复执行或漏执行。",
    )

    # ---------------- 区域 ----------------
    f.region(56, 186, 368, 722, "控制面", "CONTROL PLANE", tone="indigo")
    f.region(456, 186, 488, 722, "执行面", "EXECUTION PLANE", tone="teal")
    f.region(976, 186, 408, 722, "数据面", "DATA & STATE", tone="slate")

    # ---------------- 控制面 ----------------
    x, w = 72, 336
    f.card(x, 232, w, 158, "调度器 Scheduler", [
        "cron / interval / once · 时区与 DST 安全",
        "到期原子领取（租约）→ 计算 next_run",
        "错过补跑 · 重叠保护 · 随机抖动",
        "幂等建 Run（唯一键 + <span class='mono'>outbox</span>）",
    ], tone="indigo", tag="CORE", sub="整个系统的心跳，每秒 tick")

    f.card(x, 414, w, 112, "Web 控制台 · REST API · SSE", [
        "任务总览 / 日程日历 / 运行历史",
        "手动触发 · 暂停恢复 · 实时日志与产物",
    ], tone="white", sub="人机交互入口")

    f.card(x, 550, w, 96, "运行管理器 Run Manager", [
        "结果归档 · 三态重试策略",
        "失败告警 · 手动取消 · 人工挂起",
    ], tone="white")

    f.card(x, 670, w, 94, "通知渠道", [
        "邮件 / 飞书 / 企业微信 / Webhook",
    ], tone="amber", sub="成功摘要 · 失败告警 · 接管请求")

    f.card(x, 788, w, 96, "人工接管与审批队列", [
        "<span class='mono'>waiting_for_human</span>：暂停 Run 等人工",
        "完成 2FA / 验证码后恢复并保存会话",
    ], tone="rose")

    # ---------------- 执行面 ----------------
    ex, ew = 472, 456
    f.card(ex, 232, ew, 112, "任务队列 · 租约与重试", [
        "PostgreSQL <span class='mono'>SKIP LOCKED</span>（可选 Redis / BullMQ）",
        "可见性超时 · 心跳续租 · 崩溃自动回收",
        "优先级 · 单任务并发上限 · 失败隔离",
    ], tone="teal", tag="QUEUE")

    f.card(ex, 368, ew, 154, "无头 Worker 池 ×N", [
        "Chromium headless · 并发与内存配额",
        "Playwright 会话复用 · 代理 · 文件下载",
        "每个 Run 独立 context，跑完即焚",
        "失败自动截图 / trace / 录像留存",
    ], tone="white", sub="部署在服务器，7×24 常驻", tag="HEADLESS")

    f.card(ex, 546, ew, 134, "有头 Worker（本机桌面 / VNC）", [
        "真实浏览器窗口，对风控更友好",
        "远程桌面可视化，人可以随时接手",
        "适合首次登录、复杂验证与排障",
        "可录制操作视频，便于事后复盘",
    ], tone="white", tag="HEADED")

    f.card(ex, 704, ew, 178, "Playwright 运行时", [
        "browser context / <span class='mono'>storage_state</span> 加密载入",
        "下载目录 → 产物仓库 → 对象存储",
        "每一步结构化日志 + <span class='mono'>trace.zip</span>",
        "下载先写临时目录，校验后再入库",
        "支持 Chromium / Firefox / WebKit",
    ], tone="white", sub="统一 API：有头与无头只差一个开关")

    # ---------------- 数据面 ----------------
    dx, dw = 992, 376
    f.card(dx, 232, dw, 112, "PostgreSQL 元数据", [
        "workflow / schedule / run / attempt",
        "artifact / secret / outbox / audit",
        "每日 pg_dump 快照 + 迁移脚本",
    ], tone="slate", tag="SYSTEM OF RECORD")

    f.card(dx, 367, dw, 112, "产物仓库 Artifacts", [
        "CSV · PDF · 图片 · 截图 · trace",
        "本地目录 / S3 兼容对象存储",
        "保留策略：按任务与天数清理",
    ], tone="white")

    f.card(dx, 502, dw, 112, "密钥库 & 会话档案", [
        "凭据加密（envelope / KMS）",
        "storage_state / cookies 加密快照",
        "可轮换 · 最小权限 · 日志脱敏",
    ], tone="white")

    f.card(dx, 637, dw, 112, "可观测性", [
        "结构化日志 · 指标 · 运行时间线",
        "失败率 / 时延 / 连续失败告警",
        "每次 Run 一条 trace 链路",
    ], tone="white")

    f.card(dx, 772, dw, 112, "审计日志", [
        "谁在何时触发 / 修改 / 接管",
        "append-only，不可篡改",
        "保留策略与合规留痕",
    ], tone="white")

    # ---------------- 外部目标 ----------------
    ey, eh = 948, 118
    f.card(56, ey, 320, eh, "横切关注点", [
        "可观测性：日志 / 指标 / 追踪",
        "安全：密钥、权限、审计留痕",
        "配额：并发、触发频率、存储上限",
    ], tone="slate", tag="ALL LAYERS")

    f.card(392, ey, 260, eh, "网站 A · 导出源", [
        "登录 → 导出 CSV / 报表",
        "Cookie 会话复用 · 下载接管",
    ], tone="sky", tag="EXTERNAL")

    f.card(668, ey, 260, eh, "网站 B · 导入目标", [
        "上传 CSV → 提交导入",
        "回读结果 · 条数核对",
    ], tone="sky", tag="EXTERNAL")

    f.card(944, ey, 210, eh, "本地磁盘", [
        "下载 / 归档目录",
        "按任务 + 日期分层",
    ], tone="amber", tag="STORAGE")

    f.card(1170, ey, 210, eh, "对象存储 S3", [
        "生命周期与版本",
        "跨地域容灾（可选）",
    ], tone="amber", sub="可选 · 异地备份")

    # ---------------- 箭头 ----------------
    # ① 控制台/API → 调度器
    f.arrow([(240, 412), (240, 392)], tone="indigo", width=2)
    f.pill(262, 402, "", tone="indigo", num="1")

    # ② 调度器 → 队列
    f.arrow([(408, 312), (440, 312), (440, 252), (470, 252)], tone="indigo", width=2.2)
    f.pill(440, 232, "", tone="indigo", num="2")

    # ③ 队列 ↔ Worker
    f.arrow([(600, 346), (600, 366)], tone="teal", width=2, begin=True)
    f.pill(622, 356, "", tone="teal", num="3")

    # ④⑤ 网站 A/B 双向
    f.arrow([(526, 890), (526, 946)], tone="teal", width=2)
    f.pill(506, 918, "", tone="teal", num="4")
    f.arrow([(620, 946), (620, 890)], tone="teal", width=2, dashed=True)
    f.pill(640, 918, "", tone="teal", num="5")
    f.arrow([(792, 890), (792, 946)], tone="teal", width=1.8)
    f.arrow([(886, 946), (886, 890)], tone="teal", width=1.8, dashed=True)

    # ⑥ 执行面 ↔ 数据面
    f.arrow([(928, 760), (960, 760), (960, 430), (990, 430)], tone="teal", width=2, begin=True)
    f.pill(960, 600, "", tone="teal", num="6")

    # ⑦ 调度器 ↔ PostgreSQL（虚线跨越）
    f.arrow([(240, 232), (240, 174), (1150, 174), (1150, 230)], tone="indigo",
            width=1.6, dashed=True)
    f.pill(760, 174, "", tone="indigo", num="7")

    # ⑧ 运行管理器 → 通知渠道
    f.arrow([(240, 648), (240, 668)], tone="amber", width=1.8)
    f.pill(262, 658, "", tone="amber", num="8")

    # 产物归档 / 异地备份
    f.arrow([(1049, 890), (1049, 946)], tone="amber", width=1.8, dashed=True)
    f.pill(1120, 918, "产物归档", tone="amber", dashed=True)
    f.arrow([(1275, 890), (1275, 946)], tone="amber", width=1.6, dashed=True)
    f.pill(1330, 918, "异地备份", tone="amber", dashed=True)

    # ---------------- 图例 ----------------
    items = [
        ("1", "<b>控制台 / API → 调度器</b>：任务与日程增删改、手动触发"),
        ("2", "<b>调度器 → 队列</b>：到期领取 → 幂等建 Run（唯一键 + outbox）→ 投递"),
        ("3", "<b>队列 ↔ Worker</b>：领取、心跳续租、崩溃后重新入队"),
        ("4", "<b>Worker → 网站 A/B</b>：有头 / 无头操作网页（导出、上传、下载）"),
        ("5", "<b>网站 → Worker</b>：页面数据与文件回传，截图 / trace 留证"),
        ("6", "<b>Worker ↔ 数据面</b>：读写密钥与会话，写入结果、产物、日志"),
        ("7", "<b>调度器 ↔ PostgreSQL</b>：日程租约与 next_run 的原子更新（虚线）"),
        ("8", "<b>运行管理器 → 通知渠道</b>：成功摘要 / 失败告警 / 接管请求"),
    ]
    f.legend(56, 1096, 1328, items, cols=4)
    f.bottom = max(f.bottom, 1202)

    return f


META = dict(
    num=1,
    slug="01-system-architecture",
    name="01-系统全景架构",
    tags=["总览", "架构"],
    notes=[
        "控制面与执行面彻底解耦：调度器只写状态和队列，浏览器操作全部由 Worker 承担，任何一侧都可以独立重启、扩容。",
        "PostgreSQL 既做系统记录（system of record），也做任务队列（SKIP LOCKED）；个人版可退化为 SQLite 单进程，团队版再换 Redis / BullMQ。",
        "所有运行都由「日程 occurrence 唯一键 + outbox」保证不重不漏，执行层再做一次幂等校验（先查后写 / 批次号）。",
        "有头与无头 Worker 是同一套代码的两个运行模式，通过能力标签路由；人工接管是正式流程（waiting_for_human），不是临时救火。",
    ],
)
