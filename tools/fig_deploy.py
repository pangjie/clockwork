# -*- coding: utf-8 -*-
"""图 08 · 部署形态（Lite / Standard）"""
from figkit import Fig


def build():
    f = Fig(
        num=8,
        kicker="部署 · DEPLOYMENT",
        title="从一台电脑到一队 Worker：两种部署形态",
        sub="先 Lite 再 Standard，不要在第一天就上 K8s。形态不同，但代码、任务定义、数据库结构完全一致——"
        "升级只是换部署方式，不是重写系统。",
    )

    # ---------------- Lite ----------------
    f.region(64, 186, 620, 600, "Lite · 单机", "PERSONAL / DEMO", tone="teal")
    f.card(88, 248, 572, 118, "一个 Node / Bun 进程", [
        "Web 控制台 + REST API + SSE",
        "调度器 + Run Manager + Worker",
        "内置 Chromium，可随时切有头",
    ], tone="teal", tag="ALL-IN-ONE", sub="没有网络边界，没有额外中间件")

    f.card(88, 390, 272, 102, "SQLite 单文件", [
        "元数据 + 队列（WAL）",
        "备份 = 复制一个文件",
    ], tone="white", tag="EMBEDDED")
    f.card(388, 390, 272, 102, "本地目录", [
        "产物 / 下载 / 截图",
        "~/Heartbeat/…",
    ], tone="white", tag="DISK")

    f.card(88, 514, 572, 100, "一条命令启动", [
        "<span class='mono'>pnpm start</span>　或　<span class='mono'>docker run -v ./data:/data</span>",
        "有头模式 = 直接弹出一个真实浏览器窗口",
    ], tone="white", tag="0 运维")

    f.card(88, 638, 572, 118, "适合谁", [
        "个人 / 小团队 · 1–10 个任务 · 每天几次到几十次",
        "需要“马上能跑起来”，不想维护数据库和队列",
        "有头任务直接在本机跑，登录一次管很久",
    ], tone="white", tag="SWEET SPOT")

    # ---------------- Standard ----------------
    f.region(732, 186, 644, 600, "Standard · Docker Compose", "TEAM / PRODUCTION", tone="indigo")
    f.card(756, 248, 282, 108, "api / scheduler", [
        "无状态 API + 调度器（单活）",
        "多副本时用租约选主",
    ], tone="indigo", tag="1–2 实例")
    f.card(1070, 248, 282, 108, "PostgreSQL", [
        "元数据 + 队列 + outbox",
        "每日备份 / PITR",
    ], tone="white", tag="必须")

    f.card(756, 382, 282, 108, "worker-headless ×N", [
        "按并发与站点扩容",
        "每台 2–4 个 context",
    ], tone="teal", tag="SCALE OUT")
    f.card(1070, 382, 282, 108, "Redis / BullMQ（可选）", [
        "高吞吐时替代 DB 队列",
        "保留 DB 作为记录",
    ], tone="white", tag="可选")

    f.card(756, 516, 282, 108, "worker-headed + VNC", [
        "一块真实屏幕，人工可接管",
        "独立小主机 / 常开 Mac",
    ], tone="violet", tag="1 台")
    f.card(1070, 516, 282, 108, "MinIO / S3（可选）", [
        "产物集中存储",
        "生命周期与版本",
    ], tone="white", tag="可选")

    f.card(756, 648, 596, 108, "边界与运维", [
        "Caddy / Nginx：TLS + 登录鉴权 + 基础限流",
        "Prometheus + Loki / Grafana：指标与日志（或直接用内置面板）",
        "备份：PostgreSQL 每日 pg_dump，产物目录 / 对象存储生命周期",
    ], tone="white", tag="OPS")

    # 面板内箭头
    f.arrow([(1038, 302), (1068, 302)], tone="slate", width=1.8)
    f.arrow([(897, 358), (897, 380)], tone="slate", width=1.8)
    f.arrow([(1211, 358), (1211, 380)], tone="slate", width=1.8)
    f.arrow([(897, 492), (897, 514)], tone="slate", width=1.8)
    f.arrow([(1211, 492), (1211, 514)], tone="slate", width=1.8)

    # ---------------- 演进 ----------------
    f.card(64, 836, 400, 150, "① Lite 单机", [
        "验证需求、先跑起来",
        "任务 < 10 个 · 单机跑得动",
        "出问题直接看日志与窗口",
    ], tone="teal", tag="第 1 周")
    f.card(500, 836, 400, 150, "② Standard Compose", [
        "多 Worker 并发、有头机器分离",
        "需要告警、审计、多人使用",
        "Docker Compose 一条命令拉起",
    ], tone="indigo", tag="第 1–3 月")
    f.card(936, 836, 440, 150, "③ 编排 / Temporal（可选）", [
        "需要跨机弹性、步骤级重放",
        "Temporal 提供 durable execution",
        "大多数个人场景用不到，别提前上",
    ], tone="slate", tag="按需")

    f.arrow([(466, 911), (498, 911)], tone="slate", width=2)
    f.arrow([(902, 911), (934, 911)], tone="slate", width=2)

    f.bottom = max(f.bottom, 986)
    return f


META8 = dict(
    num=8,
    slug="08-deployment",
    name="08-部署形态",
    tags=["部署", "运维"],
    notes=[
        "Lite 形态是真实可用的：SQLite + 单进程 + 本地目录，一条命令启动，适合个人先把 80% 的重复劳动自动化掉。",
        "Standard 的关键变化只有两个：数据库换成 PostgreSQL、Worker 从进程变容器；任务定义、状态机、幂等逻辑一行不用改。",
        "有头 Worker 建议单独一台常开机器（或独立桌面会话），不要和 7×24 的无头 Worker 抢同一块屏幕。",
        "升级触发点很明确：需要多机并发、有头与无头分离、或者需要多人/审计时再上 Standard。提前上 K8s 只会增加故障面。",
    ],
)


META = META8
