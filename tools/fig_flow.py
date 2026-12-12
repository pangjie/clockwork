# -*- coding: utf-8 -*-
"""图 02 · 调度循环与时间语义   图 03 · Run 状态机"""
from figkit import Fig


# ---------------------------------------------------------------- 图 02
def build_scheduler_loop():
    f = Fig(
        num=2,
        kicker="调度 · SCHEDULING",
        title="调度循环：五步把「该跑」变成「在跑」",
        sub="调度器自身不执行浏览器操作，它只做一件事：把「某次应该发生的运行」可靠地变成一条 Run 记录。"
        "真正的复杂度在三个时间开关——错过怎么办、重叠怎么办、抖动怎么加。",
    )

    # 五步流水线
    f.region(56, 186, 1328, 238, "一次 tick 的五步", "IDEMPOTENT · REENTRANT", tone="indigo")
    steps = [
        ("1", "tick 唤醒", "事件驱动优先，每秒兜底", [
            "查询最近的 <span class='mono'>next_run</span>",
            "启动时补齐已过期日程",
            "空转开销 < 1ms",
        ]),
        ("2", "原子领取", "多实例也安全", [
            "<span class='mono'>UPDATE … RETURNING</span>",
            "<span class='mono'>FOR UPDATE SKIP LOCKED</span>",
            "写 30s 租约，防重复触发",
        ]),
        ("3", "算 occurrence", "时区与 DST 安全", [
            "cron 按 IANA 时区展开",
            "锚定计算 next_run，不漂移",
            "DST 跳过不存在的 02:30",
        ]),
        ("4", "幂等建单", "同一 occurrence 只建一次", [
            "<span class='mono'>UNIQUE(schedule, occurrence)</span>",
            "同一事务写 outbox 事件",
            "冲突即已生成，直接跳过",
        ]),
        ("5", "投递执行", "至少一次投递", [
            "outbox → 队列（可补偿）",
            "Worker 领取 + 心跳续租",
            "失败进重试 / 告警 / 人工",
        ]),
    ]
    xs = [80, 342, 604, 866, 1128]
    for (num, title, sub, lines), x in zip(steps, xs):
        f.card(x, 240, 232, 140, title, lines, tone="indigo" if num in "13" else "white",
               num=num, sub=sub)
    for i in range(4):
        f.arrow([(xs[i] + 232, 310), (xs[i + 1] - 2, 310)], tone="slate", width=2)
    # tick 回环
    f.arrow([(1244, 380), (1244, 404), (196, 404), (196, 382)], tone="indigo", width=1.8,
            dashed=True)
    f.pill(720, 404, "tick 循环 · 每秒兜底 / 事件唤醒", tone="indigo", dashed=True)

    # 三个时间开关
    f.card(56, 456, 424, 200, "错过了怎么办 · misfire", [
        "停机、休眠、重启后，本该发生的运行错过了：",
        "<span class='mono'>skip</span> 跳过，只记一笔 skipped",
        "<span class='mono'>run_once</span> 立即补跑一次（默认推荐）",
        "<span class='mono'>backfill</span> 窗口内逐次补偿（对账类）",
        "<span class='mono'>catchup_window</span> 限制补跑上限，防雪崩",
    ], tone="amber", tag="默认 run_once", sub="判定：now − occurrence > grace")

    f.card(508, 456, 424, 200, "撞车了怎么办 · overlap", [
        "上一轮还没跑完，下一轮又到期了：",
        "<span class='mono'>skip</span> 跳过并记 skipped_overlap（默认）",
        "<span class='mono'>queue</span> 排队等上一轮结束（有顺序依赖）",
        "<span class='mono'>replace</span> 终止旧轮再启动（慎用）",
        "单任务 <span class='mono'>max_instances=1</span> 兜底",
    ], tone="rose", tag="并发保护", sub="同一任务最多一个 in-flight")

    f.card(960, 456, 424, 200, "怎么错开 · jitter & 时区", [
        "09:00 一堆任务同时触发 → 限流、队列尖峰",
        "每个 occurrence 加 0~120s 随机抖动",
        "cron 按 IANA 时区；DST 春季跳过不存在时刻",
        "interval 用锚点：next = anchor + k × interval",
        "跨天 / 跨月任务一律按「下一次 occurrence」重算",
    ], tone="sky", tag="建议开启", sub="把触发时间摊开")

    # 失败与恢复
    f.region(56, 696, 1328, 302, "执行之后：失败分类与恢复", "FAILURE & RECOVERY", tone="slate")
    f.card(80, 762, 404, 148, "可重试：网络 / 超时 / 元素未出现", [
        "指数退避 + 抖动：1m → 5m → 15m",
        "最多 3 次；不产生新的 occurrence",
        "每次尝试单独记 <span class='mono'>run_attempt</span>",
        "重试不改变 Run 的幂等键",
    ], tone="amber")
    f.card(506, 762, 404, 148, "不可重试：登录失效 / 结构变化 / 校验失败", [
        "立即终态 failed + 告警（附截图 / trace）",
        "不自动重试，避免越试越糟",
        "修复后手动「补跑一次」",
        "告警里带一键打开产物的链接",
    ], tone="rose")
    f.card(932, 762, 404, 148, "需人工：验证码 / 2FA / 风控", [
        "Run → <span class='mono'>waiting_for_human</span> 并挂起",
        "通知里给远程画面 / 接管链接",
        "人工完成后恢复，保存新会话",
        "超过 N 小时未处理 → 终态 + 升级告警",
    ], tone="teal")
    f.card(80, 928, 1280, 50, "", [
        "崩溃恢复：租约过期 → 自动重新入队；outbox 未投递 → 补偿重投；重复投递 → 幂等键兜底。next_run 推进走 CAS，且只有调度器一个写者（评审补丁，见图 10）。",
    ], tone="white", cls="ghost")

    f.bottom = max(f.bottom, 998)
    return f


META2 = dict(
    num=2,
    slug="02-scheduler-loop",
    name="02-调度循环与时间语义",
    tags=["调度", "核心"],
    notes=[
        "五步全部是幂等的：租约到期可以重来，outbox 可以重投，唯一键会挡住重复建单。这是「不重不漏」的全部秘密。",
        "错过（misfire）与重叠（overlap）是两个独立开关，必须分开配置：对账任务适合补跑，抓取任务适合跳过，导入任务适合排队。",
        "抖动不是美化，是保护：整点同时触发会把目标网站和自己一起打挂。",
        "失败要分类，而不是统一重试：登录失效重试一万次也没用，只会把账号风控拉满；这类情况应该走人工接管。",
    ],
)


# ---------------------------------------------------------------- 图 03
def build_state_machine():
    f = Fig(
        num=3,
        kicker="执行 · RUN LIFECYCLE",
        title="Run 状态机：终态不可逆，attempt 可重来",
        sub="Run 是「应该发生的一次执行」，Attempt 是「实际尝试的一次」。把两者分开，重试、崩溃重投、人工接管"
        "才不会污染统计口径，也不会让你在凌晨三点看不懂告警。",
    )

    f.card(480, 206, 280, 88, "queued", [
        "已建单，等待 Worker 领取",
    ], tone="slate", tag="初始", title_size=18)
    f.card(480, 340, 280, 120, "running", [
        "执行 recipe，每一步写事件",
        "心跳延长租约（默认 30s → 90s）",
    ], tone="indigo", tag="进行中", title_size=18)
    f.card(900, 200, 240, 100, "succeeded", [
        "校验通过，产物已归档",
    ], tone="teal", tag="终态", title_size=18)
    f.card(900, 330, 240, 100, "retrying", [
        "退避等待中（1m→5m→15m）",
    ], tone="amber", tag="中间态", title_size=18)
    f.card(900, 460, 240, 100, "failed", [
        "致命错误 / 重试耗尽",
    ], tone="rose", tag="终态", title_size=18)
    f.card(900, 590, 240, 100, "canceled", [
        "用户主动取消",
    ], tone="slate", tag="终态", title_size=18)
    f.card(480, 540, 280, 110, "waiting_for_human", [
        "验证码 / 2FA / 风控拦截",
        "挂起并通知，等人工处理",
    ], tone="rose", tag="人工", title_size=16)

    # 说明卡
    f.card(56, 456, 360, 200, "Run ≠ Attempt", [
        "Run：一次「应该发生」的执行",
        "Attempt：一次实际尝试（失败 / 重试 +1）",
        "终态只写一次，attempt 可多次",
        "崩溃重投不增加「失败次数」",
        "skipped / canceled 单独统计",
    ], tone="white", sub="别把两者混在一起统计", tag="口径")

    # 边
    f.arrow([(620, 296), (620, 338)], tone="slate", width=2)
    f.pill(620, 317, "领取 · 租约 30s", tone="slate")

    f.arrow([(760, 366), (830, 366), (830, 252), (898, 252)], tone="teal", width=2)
    f.pill(864, 238, "全部通过", tone="teal")

    f.arrow([(760, 400), (898, 400)], tone="amber", width=2)
    f.pill(829, 384, "可重试错误", tone="amber")

    f.arrow([(898, 430), (762, 430)], tone="amber", width=2, dashed=True)
    f.pill(829, 449, "退避到期 · attempt+1", tone="amber", dashed=True)

    f.arrow([(740, 460), (740, 510), (898, 510)], tone="rose", width=2)
    f.pill(810, 528, "致命错误 / 超时", tone="rose")

    f.arrow([(800, 460), (800, 640), (898, 640)], tone="slate", width=1.8, dashed=True)
    f.pill(852, 656, "用户取消", tone="slate", dashed=True)

    f.arrow([(580, 460), (580, 538)], tone="rose", width=2)
    f.pill(560, 499, "登录失效 / 验证码 / 2FA", tone="rose")

    f.arrow([(680, 540), (680, 462)], tone="teal", width=2)
    f.pill(748, 501, "人工完成 · 恢复", tone="teal")

    f.arrow([(1020, 432), (1020, 458)], tone="rose", width=1.8)
    f.pill(1096, 445, "重试耗尽", tone="rose")

    # 崩溃恢复
    f.arrow([(520, 338), (520, 296)], tone="rose", width=1.6, dashed=True)
    f.pill(392, 317, "崩溃 / 租约过期 → 重新入队", tone="rose", dashed=True)

    f.card(56, 730, 1328, 74, "", [
        "终态不可逆；每次迁移写一条 <span class='mono'>run_event</span>（原因 / attempt / 耗时），前端时间线直接由事件流渲染。",
        "<span class='dim'>实线 = 正常流转　·　虚线 = 异常 / 人工 / 取消　·　↑ 上方虚线 = 恢复路径</span>",
    ], tone="white", cls="ghost")

    f.bottom = max(f.bottom, 804)
    return f


META3 = dict(
    num=3,
    slug="03-run-state-machine",
    name="03-Run状态机",
    tags=["执行", "可靠性"],
    notes=[
        "终态（succeeded / failed / canceled）只允许写一次，所有状态迁移进 run_event 表，前端运行时间线由事件流渲染，天然可回放。",
        "retrying 是独立状态而不是「还在 running」：它能把退避等待显式暴露出来，也方便在 UI 上解释「为什么还没跑」。",
        "waiting_for_human 是正式状态：它有超时、有升级告警、有恢复路径，人工处理完成后从原进度继续，而不是从头再来。",
        "崩溃恢复走虚线：Worker 失联后租约过期，Run 回到 queued 重新排队；因为执行步骤本身带幂等检查，重来是安全的。",
    ],
)


FIGURES = [
    (build_scheduler_loop, META2),
    (build_state_machine, META3),
]
