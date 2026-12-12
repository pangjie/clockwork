# -*- coding: utf-8 -*-
"""图 09 · 定时语义：cron / interval / misfire / overlap + jitter"""
from figkit import Fig


def _axis(f, x, y, w, t0, t1, ticks, tick_labels, color="#d9deee"):
    f.raw(f'<div class="track" style="left:{x}px;top:{y}px;width:{w}px;background:{color};"></div>')
    for t, lab in zip(ticks, tick_labels):
        xx = x + w * (t - t0) / (t1 - t0)
        f.raw(f'<div class="tick" style="left:{xx:.1f}px;top:{y-5}px;height:10px;"></div>')
        if lab:
            f.raw(f'<div class="tick-l" style="left:{xx-22:.1f}px;top:{y+9}px;width:44px;">{lab}</div>')


def _ev(f, x, y, color="#4f46e5", fill=True):
    cls = "ev fill" if fill else "ev"
    f.raw(f'<div class="{cls}" style="left:{x-6:.1f}px;top:{y-6}px;border-color:{color};'
          f'background:{color if fill else "#fff"};"></div>')


def _text(f, x, y, w, html, size=11.2, color="#4a5570", weight=400):
    f.raw(f'<div style="position:absolute;left:{x}px;top:{y}px;width:{w}px;font-size:{size}px;'
          f'line-height:1.55;color:{color};font-weight:{weight};letter-spacing:.01em;">{html}</div>')


def build():
    f = Fig(
        num=9,
        kicker="定时语义 · SCHEDULE SEMANTICS",
        title="定时语义：固定时间、固定频率，以及错过之后",
        sub="cron 和 interval 解决“什么时候跑”，misfire / overlap / jitter 解决“没跑成、撞车了、全挤在一起”怎么办。"
        "这四个开关决定了系统是“看起来在跑”，还是“真的靠谱”。",
    )

    # ---------------- ① cron ----------------
    f.card(64, 186, 620, 290, "① 固定时间 · cron", [
    ], tone="indigo", tag="每天 09:00", sub="cron 表达式 + IANA 时区，DST 安全")
    x0, x1 = 104, 652
    y_a = 330
    _axis(f, x0, y_a, x1 - x0, 0, 24, [0, 3, 6, 9, 12, 15, 18, 21, 24],
          ["00", "03", "06", "09", "12", "15", "18", "21", "24"])
    xa = x0 + (x1 - x0) * 9 / 24
    _ev(f, xa, y_a, "#4f46e5")
    f.pill(xa, y_a - 34, "09:00 触发", tone="indigo")
    f.pill(566, y_a - 34, "下一次 = 明日 09:00", tone="white", dashed=True)
    _text(f, 104, 372, 540,
          "cron <span class='mono'>0 9 * * *</span>　·　tz <span class='mono'>Asia/Shanghai</span><br>"
          "交易日 09:30 前完成；夏令时跳过不存在的 02:30，不提前也不重复。")

    # ---------------- ② interval ----------------
    f.card(732, 186, 644, 290, "② 固定频率 · interval", [
    ], tone="teal", tag="每 10 小时", sub="用锚点计算，而不是「上次结束 + 10h」")
    x0b, x1b = 772, 1332
    y_b1 = 330
    _axis(f, x0b, y_b1, x1b - x0b, 0, 30, [0, 10, 20, 30],
          ["00:00", "10:00", "20:00", "06:00"])
    for t in (0, 10, 20, 30):
        _ev(f, x0b + (x1b - x0b) * t / 30, y_b1, "#0d9488")
    f.pill(846, y_b1 - 32, "锚定 00:00 + k×10h", tone="teal")
    # 漂移对照
    y_b2 = 394
    f.raw(f'<div class="track" style="left:{x0b}px;top:{y_b2}px;width:{x1b-x0b}px;'
          f'background:repeating-linear-gradient(90deg,#f2c9c9 0 6px,transparent 6px 12px);'
          f'height:2px;"></div>')
    for t in (0, 10.25, 20.7):
        _ev(f, x0b + (x1b - x0b) * t / 30, y_b2, "#e11d48", fill=False)
    f.pill(806, y_b2 - 30, "now + 10h（会漂移）", tone="rose", dashed=True)
    _text(f, 772, 418, 600,
          "锚定只解决“执行耗时累积”的漂移；<b>每 10h ≠ 每天固定时刻</b>：序列是 00/10/20、06/16、02/12/22…每天平移 2h。<br>"
          "要“每天固定时刻”请用 cron；要“严格每 10h”就接受时刻平移——先确认你要哪个。", size=10.4)

    # ---------------- ③ misfire ----------------
    f.card(64, 506, 620, 272, "③ 错过了 · misfire", [
    ], tone="amber", tag="停机 / 休眠 / 重启", sub="先决定「错过一次」值不值得补")
    x0c, x1c = 104, 652
    y_c = 630
    _axis(f, x0c, y_c, x1c - x0c, 18, 36, [18, 21, 24, 27, 30, 33, 36],
          ["18:00", "21:00", "00:00", "03:00", "06:00", "09:00", "12:00"])
    # 停机窗口 20:00 - 次日 10:00
    cx1 = x0c + (x1c - x0c) * (20 - 18) / 18
    cx2 = x0c + (x1c - x0c) * (34 - 18) / 18
    f.raw(f'<div class="win rose" style="left:{cx1:.1f}px;top:{y_c-26}px;width:{cx2-cx1:.1f}px;height:26px;'
          f'border-radius:7px;display:flex;align-items:center;justify-content:center;'
          f'font-size:9.6px;color:#be123c;letter-spacing:.04em;">停机 / 休眠</div>')
    # 00:00 的错过点
    xm = x0c + (x1c - x0c) * (24 - 18) / 18
    _ev(f, xm, y_c, "#e11d48")
    f.pill(xm + 92, y_c - 62, "00:00 这次被错过", tone="rose", dashed=True)
    _text(f, 104, 670, 540,
          "<b>skip</b>：跳过，只记 skipped（高频抓取）　　"
          "<b>run_once</b>：恢复后立刻补一次（默认，窗口 6h）<br>"
          "<b>backfill</b>：窗口内逐次补跑（对账类；有上限，防雪崩）", size=11.1)

    # ---------------- ④ overlap + jitter ----------------
    f.card(732, 506, 644, 272, "④ 重叠与抖动 · overlap / jitter", [
    ], tone="rose", tag="并发保护", sub="同一任务永远最多一个「在飞」的 Run")
    x0d, x1d = 772, 1332
    y_d = 636
    _axis(f, x0d, y_d, x1d - x0d, 7, 13, [7, 8, 9, 10, 11, 12, 13],
          ["07", "08", "09", "10", "11", "12", "13"])
    # 长跑窗口 08:00 - 11:20
    bx1 = x0d + (x1d - x0d) * 1 / 6
    bx2 = x0d + (x1d - x0d) * 4.33 / 6
    f.raw(f'<div class="win" style="left:{bx1:.1f}px;top:{y_d-40}px;width:{bx2-bx1:.1f}px;height:26px;'
          f'border-radius:7px;display:flex;align-items:center;justify-content:center;'
          f'font-size:9.8px;color:#4338ca;">上一轮仍在跑（08:00 → 11:20）</div>')
    xdue = x0d + (x1d - x0d) * 3 / 6
    _ev(f, xdue, y_d, "#e11d48")
    f.pill(xdue + 36, y_d - 74, "10:00 又到期 → 重叠", tone="rose", dashed=True)
    _text(f, 772, 676, 560,
          "<b>skip</b> 跳过并标记（默认）　　<b>queue</b> 排队等它结束<br>"
          "<b>replace</b> 终止旧轮再启动（慎用）　　<b>jitter</b> 整点 + 0~120s 随机，避免打满目标站", size=11.1)

    # ---------------- 默认组合 ----------------
    f.card(64, 808, 1312, 62, "", [
        "默认组合：<b>run_once</b>（补跑窗口 6h）+ <b>skip</b>（重叠）+ <b>jitter 0~120s</b>；"
        "对账任务改 backfill，高频抓取改 skip，导入类任务改 queue。",
    ], tone="white", cls="ghost")

    f.bottom = max(f.bottom, 870)
    return f


META9 = dict(
    num=9,
    slug="09-schedule-semantics",
    name="09-定时语义",
    tags=["定时", "语义"],
    notes=[
        "固定时间与固定频率是两种不同的心智模型：cron 关心「日历上的某个点」，interval 关心「两次之间的间隔」，配置界面必须分开。",
        "interval 必须用锚点公式，否则每次执行耗时都会累积成漂移；这是最容易被忽略、又最难事后补救的一个坑。",
        "misfire 与 overlap 是默认值问题：大多数任务的安全默认是「补跑一次 + 跳过重叠」，而对账 / 导入类任务需要显式改成 backfill / queue。",
        "jitter 是成本最低的保护：整点同时触发会把目标网站和自己一起打挂，加 0~120s 随机偏移就能解决。",
    ],
)


META = META9
