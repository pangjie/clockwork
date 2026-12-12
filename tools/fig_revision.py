# -*- coding: utf-8 -*-
"""图 10 · v1.1 评审修订：外部副作用幂等 / 调度 CAS / 数据增补"""
from figkit import Fig


def build():
    f = Fig(
        num=10,
        kicker="v1.1 · RELIABILITY PATCH",
        title="评审后修订：给「结果未知」一个名字",
        sub="独立评审抓出三个 P0：上传前查重不成立、补跑可能导错日期、next_run 推进没有 CAS。"
        "这一页是修订后的补丁：外部操作状态机、调度推进事务、数据模型增补。",
    )

    # ---------------- ① 外部副作用 ----------------
    f.card(64, 186, 620, 360, "① 外部副作用：op_key 状态机", [
        "<span class='mono'>op_key = sha256(site, 业务主键, 源文件哈希)</span> · <b>UNIQUE</b>",
        "提交前写 <b>pending</b>；发出后写 <b>submitted</b>；回读成功才 <b>confirmed</b>",
        "超时 / 断线 = <b>unknown</b>：禁止自动重试提交",
        "unknown → 按日期 / 批次回查：命中则 confirmed，未命中才允许重试",
        "站点查不到结果 → 半自动，人工确认（能力问题，不是 bug）",
    ], tone="indigo", tag="P0 补丁", sub="上传 / 提交 / 支付这类步骤，不能只靠重试")

    # 正常路径
    f.pill(122, 404, "pending", tone="slate", dashed=True)
    f.pill(246, 404, "submitted", tone="amber", dashed=True)
    f.pill(392, 404, "confirmed", tone="teal", dashed=True)
    f.arrow([(170, 404), (230, 404)], tone="slate", width=1.4)
    f.arrow([(306, 404), (376, 404)], tone="teal", width=1.4)
    f.raw('<div style="position:absolute;left:484px;top:396px;font-size:10.3px;color:#8b94ab;">'
          '正常路径：pending → submitted → confirmed</div>')
    # 异常路径
    f.pill(122, 456, "submitted", tone="amber", dashed=True)
    f.pill(246, 456, "unknown", tone="rose", dashed=True)
    f.pill(400, 456, "回查 reconcile", tone="sky", dashed=True)
    f.pill(552, 456, "confirmed / 人工", tone="teal", dashed=True)
    f.arrow([(174, 456), (230, 456)], tone="rose", width=1.4, dashed=True)
    f.arrow([(306, 456), (384, 456)], tone="rose", width=1.4, dashed=True)
    f.arrow([(496, 456), (536, 456)], tone="rose", width=1.4, dashed=True)
    f.raw('<div style="position:absolute;left:88px;top:486px;font-size:10.6px;color:#8b94ab;">'
          '异常路径：结果未知（unknown）只回查、不自动重试提交；回查无接口 → 人工确认</div>')

    # ---------------- ② 调度推进 ----------------
    f.card(732, 186, 644, 360, "② 调度推进：CAS + 单一写者", [
    ], tone="teal", tag="P0 补丁", sub="建单、outbox、推进 next_run 必须在同一个事务里")
    f.raw(f'<div class="code" style="left:756px;top:292px;width:596px;">'
          "BEGIN;\n"
          "  INSERT INTO runs (...) ON CONFLICT DO NOTHING;\n"
          "  INSERT INTO outbox_events (...);\n"
          "  UPDATE schedules\n"
          "     SET next_run_at = $next, lease_until = NULL\n"
          "   WHERE id = $id AND next_run_at = $observed;\n"
          "  -- 影响 0 行 → 说明已被推进，重读重算，不重复建单\n"
          "COMMIT;</div>")
    f.raw('<div style="position:absolute;left:756px;top:452px;width:600px;font-size:11.2px;'
          'line-height:1.62;color:#414c66;">'
          "· <b>grace</b> 默认 5 分钟：tick 慢几十秒不再被误判为「错过」<br>"
          "· <b>run_once</b> 也受 catchup_window 限制：只补一次，直接推进到 now 之后<br>"
          "· <b>next_run 唯一写者 = 调度器</b>；Worker 只写 Run 状态，不碰日程<br>"
          "· Worker 领取 Run 用 CAS（status + attempt_no），重复投递不会并发执行</div>")

    # ---------------- ③ 数据增补 ----------------
    f.card(64, 566, 1312, 250, "", [
    ], tone="slate", tag="图 06 增补", sub="")
    f.raw('<div style="position:absolute;left:88px;top:600px;font-size:14px;font-weight:750;'
          'color:#111a30;">③ 数据模型增补：新增两张表 + 关键字段</div>')
    f.raw('<div style="position:absolute;left:88px;top:628px;font-size:11px;color:#8b94ab;">'
          '图 06 是 v1.0 核心模型，以下为 v1.1 增补；字段名可直接用于迁移脚本</div>')

    cards = [
        ("external_operations", "外部操作账本", [
            "op_key · unique", "run_id / step", "state enum",
            "external_id", "attempts / last_error",
        ], "indigo"),
        ("schedule_skips", "跳过账本（比塞进 runs 安全）", [
            "schedule_id / occurrence_at", "reason: misfire | overlap",
            "at", "可回查、可补跑",
        ], "amber"),
        ("runs 增补", "执行权与心跳", [
            "lease_owner / lease_until", "heartbeat_at", "unknown_outcome_at",
            "next_run 不在这里",
        ], "teal"),
        ("artifacts 增补", "保留与清理", [
            "retention_until", "deleted_at", "run-tmp TTL 7 天",
            "磁盘 80% 水位告警",
        ], "slate"),
    ]
    xs = [88, 408, 728, 1048]
    for (title, sub, lines, tone), x in zip(cards, xs):
        f.card(x, 650, 300, 160, title, lines, tone=tone, sub=sub, pad=12, line_cls="tiny")

    # ---------------- 修订后的 MVP 边界 ----------------
    f.card(64, 854, 1312, 78, "", [
        "修订后的 MVP 边界：只保留 <b>run_once + skip / queue</b>、仅 Chromium、trace <b>retain-on-failure</b>、本机有头即「人工接管」；"
        "场景二全自动验收，场景一先半自动（导入结果人工确认），确认 B 站幂等 / 查询能力后再开全自动。",
        "<span class='dim'>砍掉：多后端抽象、Temporal、多浏览器、录像、SSE 实时日志、版本表、日历拖拽（全部推到 v1.1+）</span>",
    ], tone="white", cls="ghost")

    f.bottom = max(f.bottom, 932)
    return f


META10 = dict(
    num=10,
    slug="10-review-revision",
    name="10-评审修订-可靠性补强",
    tags=["v1.1", "可靠性", "评审修订"],
    notes=[
        "P0 一：幂等不能只做「上传前查重」——批次号是上传后才有的。改为 op_key 唯一 + 外部操作状态机，结果未知（unknown）时只回查、不重提。",
        "P0 二：recipe 必须拿到逻辑时间（occurrenceAt / window），不能用系统当前时间算业务日期；补跑、排队跨天、手动运行都要显式指定窗口。",
        "P0 三：建单 + outbox + 推进 next_run 放进同一事务，推进用 CAS；next_run 只有调度器一个写者，Worker 不碰日程。",
        "P1 补丁：schedule_skips 账本（跳过可审计）、grace 5 分钟、catchup_window 限制 run_once、会话锁与写回 CAS、trace / 截图脱敏、控制台鉴权、产物保留与磁盘水位。",
        "评审同时建议砍 MVP 范围：单后端、少量语义开关、失败才留 trace、本机有头即人工接管；先做场景二全自动 + 场景一半自动，避免两周排期爆掉。",
    ],
)


META = META10
