# -*- coding: utf-8 -*-
"""图 06 · 数据模型（ERD）"""
from figkit import Fig


def build():
    f = Fig(
        num=6,
        kicker="数据 · DATA MODEL",
        title="数据模型：把「配置 / 执行 / 证据」分开存",
        sub="配置域描述“做什么、何时做”，执行域记录“做没做、做了几次”，产物域保存“做成了什么”。"
        "三域之间只有外键，没有隐式状态；任何一次运行都能沿外键还原出完整证据链。",
    )
    W, X = 286, [64, 406, 748, 1090]

    # ---------------- 配置域 ----------------
    f.entity(X[0], 186, W, "workflow", "CONFIG", [
        ("id", "uuid · pk", "pk"),
        ("name", "text", ""),
        ("recipe_key", "text", ""),
        ("params", "jsonb", ""),
        ("enabled", "bool", ""),
        ("created_at", "timestamptz", ""),
    ], tone="indigo")

    f.entity(X[1], 186, W, "workflow_version", "CONFIG", [
        ("id", "uuid · pk", "pk"),
        ("workflow_id", "uuid · fk", "fk"),
        ("version", "int", ""),
        ("recipe_hash", "text", ""),
        ("created_at", "timestamptz", ""),
    ], tone="indigo")

    f.entity(X[2], 186, W, "schedule", "CONFIG", [
        ("id", "uuid · pk", "pk"),
        ("workflow_id", "uuid · fk", "fk"),
        ("kind", "cron | interval | once", ""),
        ("expression", "text", ""),
        ("timezone", "text", ""),
        ("misfire_policy", "enum", ""),
        ("overlap_policy", "enum", ""),
        ("next_run_at", "timestamptz", ""),
        ("lease_until", "timestamptz", ""),
    ], tone="indigo", note="next_run / 租约由调度器原子更新")

    f.entity(X[3], 186, W, "run", "EXEC", [
        ("id", "uuid · pk", "pk"),
        ("schedule_id", "uuid · fk", "fk"),
        ("workflow_version_id", "uuid · fk", "fk"),
        ("occurrence_at", "timestamptz", ""),
        ("idempotency_key", "text · unique", ""),
        ("status", "enum", ""),
        ("triggered_by", "enum", ""),
        ("finished_at", "timestamptz", ""),
    ], tone="teal", note="UNIQUE(schedule_id, occurrence_at)")

    # ---------------- 参考 / 队列 / 尝试 ----------------
    f.entity(X[0], 500, W, "secret", "REF", [
        ("id", "uuid · pk", "pk"),
        ("scope", "varchar", ""),
        ("name", "varchar", ""),
        ("cipher_ref", "text", ""),
        ("rotated_at", "timestamptz", ""),
    ], tone="slate", note="密文存储，日志脱敏")

    f.entity(X[1], 500, W, "browser_profile", "REF", [
        ("id", "uuid · pk", "pk"),
        ("site", "varchar", ""),
        ("storage_state_path", "text", ""),
        ("locked_by", "varchar", ""),
        ("updated_at", "timestamptz", ""),
    ], tone="slate", note="同站点同账号只允许一个在跑")

    f.entity(X[2], 500, W, "outbox_event", "QUEUE", [
        ("id", "uuid · pk", "pk"),
        ("run_id", "uuid · fk", "fk"),
        ("type", "varchar", ""),
        ("payload", "jsonb", ""),
        ("published_at", "timestamptz", ""),
        ("attempts", "int", ""),
    ], tone="amber", note="事务内写入，投递器补偿")

    f.entity(X[3], 500, W, "run_attempt", "EXEC", [
        ("id", "uuid · pk", "pk"),
        ("run_id", "uuid · fk", "fk"),
        ("attempt_no", "int", ""),
        ("status", "enum", ""),
        ("error_class", "text", ""),
        ("started_at", "timestamptz", ""),
    ], tone="teal", note="每次实际尝试一行")

    # ---------------- 证据 / 审计 ----------------
    f.entity(X[0], 760, W, "notification_channel", "REF", [
        ("id", "uuid · pk", "pk"),
        ("kind", "email | webhook | im", ""),
        ("target", "text", ""),
        ("enabled", "bool", ""),
        ("created_at", "timestamptz", ""),
    ], tone="sky", note="成功摘要 / 失败告警 / 接管")

    f.entity(X[1], 760, W, "audit_log", "AUDIT", [
        ("id", "bigserial · pk", "pk"),
        ("actor", "text", ""),
        ("action", "varchar", ""),
        ("target_type / id", "varchar · uuid", ""),
        ("at", "timestamptz", ""),
        ("ip", "inet", ""),
    ], tone="slate", note="append-only，含人工操作")

    f.entity(X[2], 760, W, "artifact", "DATA", [
        ("id", "uuid · pk", "pk"),
        ("run_id", "uuid · fk", "fk"),
        ("kind", "csv | pdf | png | trace", ""),
        ("path", "text", ""),
        ("size_bytes", "bigint", ""),
        ("sha256", "char(64)", ""),
    ], tone="amber", note="path + sha256 可去重")

    f.entity(X[3], 760, W, "run_event", "EXEC", [
        ("id", "bigserial · pk", "pk"),
        ("run_id", "uuid · fk", "fk"),
        ("at", "timestamptz", ""),
        ("type", "enum", ""),
        ("reason", "text", ""),
        ("payload", "jsonb", ""),
    ], tone="teal", note="前端时间线由事件流渲染")

    # ---------------- 关系 ----------------
    f.arrow([(350, 270), (404, 270)], tone="slate", width=2)
    f.pill(377, 252, "1 : N", tone="white", dashed=True, size=9.5)

    f.arrow([(692, 270), (746, 270)], tone="slate", width=2)
    f.pill(719, 252, "1 : N", tone="white", dashed=True, size=9.5)

    f.arrow([(1034, 270), (1088, 270)], tone="slate", width=2)
    f.pill(1061, 252, "1 : N", tone="white", dashed=True, size=9.5)

    # workflow → secret
    f.arrow([(207, 357), (207, 498)], tone="slate", width=1.6, dashed=True)
    f.pill(207, 424, "引用", tone="slate", dashed=True)

    # workflow → browser_profile
    f.arrow([(350, 330), (378, 330), (378, 460), (549, 460), (549, 498)],
            tone="slate", width=1.6, dashed=True)
    f.pill(462, 460, "使用", tone="slate", dashed=True)

    # schedule → outbox
    f.arrow([(891, 438), (891, 498)], tone="amber", width=2)
    f.pill(891, 468, "派发", tone="amber")

    # run → run_attempt
    f.arrow([(1233, 398), (1233, 498)], tone="teal", width=2)
    f.pill(1233, 448, "1 : N", tone="white", dashed=True, size=9.5)

    # run → artifact
    f.arrow([(1140, 398), (1055, 398), (1055, 720), (891, 720), (891, 758)],
            tone="amber", width=1.8, dashed=True)
    f.pill(962, 720, "1 : N", tone="white", dashed=True, size=9.5)

    # run_attempt → run_event
    f.arrow([(1233, 691), (1233, 758)], tone="teal", width=1.8, dashed=True)
    f.pill(1233, 725, "1 : N", tone="white", dashed=True, size=9.5)

    # ---------------- 说明 ----------------
    f.card(64, 975, 1312, 56, "", [
        "外键在 N 侧（1 : N）　·　虚线 = 软引用 / 可选　·　所有表带 created_at / updated_at　·　"
        "run / artifact 只归档不物理删除　·　run_event / audit_log 为 append-only",
    ], tone="white", cls="ghost")

    f.bottom = max(f.bottom, 1031)
    return f


META6 = dict(
    num=6,
    slug="06-data-model",
    name="06-数据模型ERD",
    tags=["数据", "ERD"],
    notes=[
        "三域分离是这套模型最重要的决定：配置可以改、执行记录不可改、产物可归档。因此在 UI 上「改任务」永远不会污染历史运行。",
        "run 的唯一索引 (schedule_id, occurrence_at) 是「不重复触发」的最后一道闸；outbox 是「不漏投递」的保证；两者合起来就是 at-least-once + 幂等。",
        "run_attempt 与 run 分开：崩溃重投、自动重试都只增加 attempt，不改变 run 的幂等键，所以统计「失败次数」不会虚高。",
        "artifact 用 path + sha256 去重，同一份报表在 10 小时轮询里内容不变时只存一份，保留策略按天数与份数双阈值清理。",
    ],
)


META = META6
