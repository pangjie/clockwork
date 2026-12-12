# -*- coding: utf-8 -*-
"""图 04 / 05 · 两条真实任务链路的时序图"""
from figkit import Fig


# ---------------------------------------------------------------- 图 04
def build_daily_transfer():
    f = Fig(
        num=4,
        kicker="场景一 · DAILY TRANSFER",
        title="时序：每天 09:00，从网站 A 导出并导入网站 B",
        sub="固定时间任务。整条链路的难点不是点击，而是每一步的幂等与校验：重复导出、重复导入、导入到一半失败，"
        "都必须能安全地重来。图中标注了每一步的幂等键与证据落点。",
    )
    actors = [
        dict(name="调度器", sub="cron · next_run", tone="indigo"),
        dict(name="队列 / 数据库", sub="租约 · outbox", tone="slate"),
        dict(name="Worker", sub="Chromium · headless", tone="teal"),
        dict(name="网站 A", sub="导出源", tone="sky"),
        dict(name="网站 B", sub="导入目标", tone="sky"),
        dict(name="产物 / 通知", sub="文件 · 邮件", tone="amber"),
    ]
    events = [
        dict(t="phase", num="1", text="触发与建单 · 幂等键先行"),
        dict(t="msg", a=0, b=1, text="tick 领取到期日程（写 30s 租约）", tone="indigo"),
        dict(t="self", a=0, tone="indigo", title="调度器内部", text=[
            "occurrence = 2026-12-10 09:00（Asia/Shanghai）",
            "幂等键 = schedule#2026-12-10T09:00",
        ]),
        dict(t="msg", a=0, b=1, text="同一事务：写 Run #r-42 + outbox 事件", tone="indigo"),
        dict(t="msg", a=1, b=2, text="投递；Worker 领取并心跳续租", tone="teal"),

        dict(t="phase", num="2", text="浏览器与导出 · A 站"),
        dict(t="self", a=2, tone="teal", title="启动浏览器", text=[
            "headless 启动；载入 A / B 的 storage_state",
            "每个 Run 使用独立的临时下载目录",
        ]),
        dict(t="msg", a=2, b=3, text="打开导出页 → 选「昨日」→ 点击导出", tone="teal"),
        dict(t="msg", a=3, b=2, text="下载 CSV（或返回下载链接）", tone="slate", dashed=True),
        dict(t="self", a=2, tone="teal", title="校验与留证", text=[
            "表头 / 行数 > 0 / sha256 校验",
            "写入产物仓库；保留截图与 trace",
        ]),

        dict(t="phase", num="3", text="导入与核对 · B 站"),
        dict(t="msg", a=2, b=4, text="登录 B（会话复用）→ 上传 CSV → 提交导入", tone="sky"),
        dict(t="msg", a=4, b=2, text="导入结果：成功 1,284 行 / 失败 0", tone="slate", dashed=True),
        dict(t="self", a=2, tone="teal", title="终态判定", text=[
            "导入前按批次号查重，避免重复导入",
            "核对条数一致 → Run = succeeded",
        ]),

        dict(t="phase", num="4", text="收尾与下一次触发"),
        dict(t="msg", a=2, b=5, text="更新状态 + 发送成功通知（可选）", tone="amber"),
        dict(t="msg", a=1, b=0, text=["释放租约，写 next_run", "= 明日 09:00 + 0~120s 抖动"], tone="indigo"),
        dict(t="note", a=0, b=4, tone="amber", title="异常分支（正式状态，不是临时 if-else）", text=[
            "A 登录失效 / B 验证码 → Run = waiting_for_human，通知人工接管（见 图 07）；",
            "B 导入失败 → 先用批次号查重再决定重试；重复投递由幂等键兜底。",
        ]),
    ]
    f.sequence(56, 190, 1328, actors, events)
    return f


META4 = dict(
    num=4,
    slug="04-daily-export-import",
    name="04-时序-每日导出导入",
    tags=["场景", "时序"],
    notes=[
        "这个任务的幂等点有两个：导出侧（同一天只导一次）与导入侧（批次号查重）。重试时先查后写，才能保证「最多一次业务效果」。",
        "下载先落临时目录，校验表头 / 行数 / 哈希后再进产物仓库——坏文件不进入下游，失败时也有证据可查。",
        "导入结果必须回读核对（成功行数、失败行数），而不是点完按钮就当成功。这一步是定时任务最容易偷懒、也最容易出事的地方。",
        "如果 B 站导入很慢，可以把「提交导入」和「回读结果」拆成两个任务：前者触发、后者 10 分钟后核对，避免单次 Run 超时。",
    ],
)


# ---------------------------------------------------------------- 图 05
def build_ten_hour_download():
    f = Fig(
        num=5,
        kicker="场景二 · EVERY 10H DOWNLOAD",
        title="时序：每 10 小时下载内容并保存到本地",
        sub="固定频率任务。频率不是「上次结束后 + 10h」，而是「锚点 + 10h × n」——否则每次执行耗时都会让下一轮悄悄漂移。"
        "下载、校验、去重、归档、清理，五步都要留痕。",
    )
    actors = [
        dict(name="调度器", sub="interval · 锚点", tone="indigo"),
        dict(name="队列 / 数据库", sub="租约 · outbox", tone="slate"),
        dict(name="Worker", sub="Chromium · headless", tone="teal"),
        dict(name="目标网站", sub="报表 / 文件", tone="sky"),
        dict(name="本地归档", sub="磁盘 · 产物", tone="amber"),
    ]
    events = [
        dict(t="phase", num="1", text="定时与建单 · 锚定不漂移"),
        dict(t="msg", a=0, b=1, text=["tick：next_run = 20:00", "锚点 00:00 + 10h × n"], tone="indigo"),
        dict(t="self", a=0, tone="indigo", title="调度器内部", text=[
            "幂等键 = schedule#2026-12-10T20:00",
            "同一事务写 Run + outbox",
        ]),
        dict(t="msg", a=1, b=2, text="投递；Worker 领取并心跳续租", tone="teal"),

        dict(t="phase", num="2", text="下载与校验 · 先临时后归档"),
        dict(t="self", a=2, tone="teal", title="准备下载", text=[
            "headless 启动，复用登录态",
            "每次 Run 独立临时下载目录",
        ]),
        dict(t="msg", a=2, b=3, text="打开报表页 → 选时间范围 → 点击下载", tone="teal"),
        dict(t="msg", a=3, b=2, text="返回 PDF / CSV / ZIP 文件", tone="slate", dashed=True),
        dict(t="self", a=2, tone="teal", title="校验与去重", text=[
            "HTTP 状态 / 文件大小 / sha256",
            "与上次对比：内容未变 → 跳过归档",
        ]),

        dict(t="phase", num="3", text="归档与保留策略"),
        dict(t="msg", a=2, b=4, text=["写归档目录 + meta.json", "含来源 / 哈希 / 下载时间"], tone="amber"),
        dict(t="msg", a=4, b=2, text="返回 artifact_id / 文件路径", tone="slate", dashed=True),
        dict(t="self", a=2, tone="teal", title="清理", text=[
            "保留：最近 30 天 / 最近 48 份",
            "旧文件软删除到回收目录，可追溯",
        ]),

        dict(t="phase", num="4", text="收尾与下一次触发"),
        dict(t="msg", a=2, b=1, text="Run=succeeded；记录耗时、大小、哈希", tone="teal"),
        dict(t="msg", a=1, b=0, text=["写 next_run = 明日 06:00", "anchor + k×10h，永不漂移"], tone="indigo"),
        dict(t="note", a=0, b=3, tone="amber", title="失败分支", text=[
            "网络错误 → 指数退避重试（≤3 次）；连续 2 轮失败 → 告警；",
            "校验不通过 → 终态 failed，保留坏文件作为证据，不覆盖上一份好数据。",
        ]),
    ]
    f.sequence(56, 190, 1328, actors, events)
    return f


META5 = dict(
    num=5,
    slug="05-ten-hour-download",
    name="05-时序-每10小时下载",
    tags=["场景", "时序"],
    notes=[
        "固定频率一定要用锚点计算（anchor + k×interval），而不是 now + interval：否则执行耗时会让触发时间越漂越远，日志里只剩「大概每 10 小时」。",
        "下载先写临时目录，校验通过再 move 到归档目录——浏览器下载中断会留下半截文件，直接归档等于埋雷。",
        "内容哈希去重很实用：很多报表在无数据时内容不变，没必要重复存 48 份。",
        "保留策略要写进配置（天数 / 份数），并且软删除：误删一份历史文件，往往比少跑一次定时更让人心疼。",
    ],
)


FIGURES = [
    (build_daily_transfer, META4),
    (build_ten_hour_download, META5),
]
