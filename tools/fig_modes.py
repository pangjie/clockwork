# -*- coding: utf-8 -*-
"""图 07 · 有头 / 无头 / 人工接管"""
from figkit import Fig


def build():
    f = Fig(
        num=7,
        kicker="执行模式 · HEADED / HEADLESS / HUMAN",
        title="有头与无头：同一套任务，三种执行方式",
        sub="无头负责规模，有头负责“像人一样”和排障，人工接管负责验证码 / 2FA 这类机器过不去的关卡。"
        "三者不是三套代码，而是同一份 recipe 的三种运行方式——切换只改一个声明。",
    )

    # 声明 + 路由
    f.card(64, 186, 560, 170, "任务声明 · 运行需求", [
        "mode: <span class='mono'>headless | headed | auto</span>（auto = 失败后转有头重试）",
        "profile: <span class='mono'>siteA-session</span>（站点会话档案）",
        "viewport 1440×900 · locale zh-CN · tz Asia/Shanghai",
        "proxy / UA / 下载目录 / 并发上限",
    ], tone="indigo", tag="写在 Workflow 里", sub="改声明即可换运行方式，不改代码")

    f.card(680, 186, 696, 170, "能力路由 Capability Router", [
        "Worker 注册时上报：headless / headed / 站点白名单 / 并发余量",
        "匹配失败 → Run 保持 queued 并告警，绝不偷偷降级模式",
        "同一 recipe：两种模式共用步骤、断言与幂等校验",
    ], tone="teal", tag="调度器内", sub="把 Run 派给“能跑它”的 Worker")

    f.arrow([(624, 271), (678, 271)], tone="indigo", width=2)
    f.pill(652, 253, "声明能力", tone="indigo", dashed=True)

    # 三条泳道
    f.card(64, 450, 420, 220, "无头 Worker（服务器）", [
        "Chromium <span class='mono'>--headless=new</span>，无窗口、可并发",
        "每个 Run 独立 context，跑完即焚",
        "并发与内存配额；代理 / UA / 指纹可配",
        "截图 / trace / 录像全程留证",
        "适合约 95% 的常规导出、下载、导入",
        "失败率超阈值 → 自动熔断并告警",
    ], tone="teal", tag="HEADLESS", sub="7×24 常驻，单位成本最低")

    f.card(520, 450, 420, 220, "有头 Worker（你的 Mac / 桌面）", [
        "真实窗口 + 真实输入，最接近真人操作",
        "首次登录、复杂验证、风控严格的站点",
        "VNC / 远程桌面可随时围观与接手",
        "本机合盖会休眠 → 建议常开小主机",
        "同一 recipe，只换 launch 参数",
        "Playwright Inspector 可现场调试",
    ], tone="violet", tag="HEADED", sub="一台机器一个桌面会话，能力稀缺")

    f.card(976, 450, 400, 220, "人工接管（Human-in-the-loop）", [
        "验证码 / 2FA / 账号异常 / 合规审批",
        "Run → <span class='mono'>waiting_for_human</span>，挂起等通知",
        "人打开远程画面完成验证（或扫码）",
        "完成后保存新 storage_state，恢复 Run",
        "超时未处理 → 终态 + 升级告警",
        "扫码 / 远程协助 / 人工操作均可",
    ], tone="rose", tag="HUMAN", sub="人只处理机器过不去的 5%")

    # 路由到泳道
    f.arrow([(730, 358), (730, 448)], tone="teal", width=2)
    f.pill(730, 404, "无头池", tone="teal")
    f.arrow([(680, 320), (654, 320), (654, 410), (274, 410), (274, 448)],
            tone="teal", width=1.8, dashed=True)
    f.pill(452, 410, "headless 池", tone="teal", dashed=True)
    f.arrow([(1176, 358), (1176, 448)], tone="rose", width=1.8, dashed=True)
    f.pill(1176, 404, "需要时", tone="rose", dashed=True)

    # 人工与有头之间的“一张屏幕”
    f.arrow([(976, 560), (942, 560)], tone="rose", width=1.8, dashed=True)

    # 会话与证据
    f.card(64, 706, 420, 140, "会话档案 storage_state", [
        "登录后的 cookies / localStorage 加密保存",
        "按站点分 profile，可多账号并行",
        "人工接管后自动更新快照，下次免登录",
    ], tone="amber", tag="SESSION")

    f.card(520, 706, 420, 140, "证据与产物", [
        "截图 / trace.zip / 操作视频",
        "下载文件 → 临时目录 → 校验后入库",
        "失败时自动附在告警与运行详情里",
    ], tone="amber", tag="EVIDENCE")

    f.card(976, 706, 400, 140, "并发与配额", [
        "每站点并发上限，防封号",
        "每 Worker 内存 / CPU / 超时配额",
        "连续失败熔断：自动暂停日程并告警",
    ], tone="slate", tag="GUARD")

    f.arrow([(274, 672), (274, 704)], tone="slate", width=1.6)
    f.arrow([(730, 672), (730, 704)], tone="slate", width=1.6)
    f.arrow([(1176, 672), (1176, 704)], tone="slate", width=1.6)

    f.card(64, 876, 1312, 64, "", [
        "选择建议：默认无头 → 登录 / 验证码自动转人工 → 只有确实需要真实窗口时才用有头。"
        "「为了看起来更像人」而常开有头，成本高、难扩展，收益却往往不如直接做好会话复用与人工接管。",
    ], tone="white", cls="ghost")

    f.bottom = max(f.bottom, 940)
    return f


META7 = dict(
    num=7,
    slug="07-headed-headless-human",
    name="07-有头无头与人工接管",
    tags=["执行环境", "人工接管"],
    notes=[
        "有头 / 无头 / 人工不是三套实现：recipe 是同一个，差别只在 launch 参数和「谁在操作」。这让调试与生产行为尽量一致。",
        "auto 模式很实用：先无头跑，遇到登录或验证码失败再自动转有头重试一次——大多数任务因此永远不需要人工。",
        "人工接管必须是一等公民：有状态、有通知、有超时、有升级路径，并且接管结束后把新会话写回档案，这样同一件事不会每天都要人做一遍。",
        "有头 Worker 的稀缺资源是「一块屏幕」。它适合做登录态维护、验证码处理和排障，而不是日常批量跑任务。",
    ],
)


META = META7
