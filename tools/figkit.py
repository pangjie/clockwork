# -*- coding: utf-8 -*-
"""figkit —— 用 HTML/CSS 排版设计图，再用无头 Chrome 截成 PNG。

作者：DeepSeek Harness · 心跳调度 Heartbeat
思路：所有坐标显式给出（图样讲究精确），组件只负责“长成什么样”。
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

BG = "#f3f5fb"
INK = "#0f172a"
MUTED = "#5b6478"
HAIR = "#dfe3ef"
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

TONES = {
    "indigo": dict(line="#c9cdf9", tint="#eef0ff", ink="#4338ca", solid="#4f46e5"),
    "teal":   dict(line="#b9e4dc", tint="#ecfdf8", ink="#0f766e", solid="#0d9488"),
    "amber":  dict(line="#efd9ac", tint="#fff8e8", ink="#b45309", solid="#d97706"),
    "rose":   dict(line="#f5c8d2", tint="#fff1f4", ink="#be123c", solid="#e11d48"),
    "slate":  dict(line="#d5dbe8", tint="#f3f5fa", ink="#334155", solid="#55708f"),
    "sky":    dict(line="#bfe1f5", tint="#f0f9ff", ink="#0369a1", solid="#0284c7"),
    "violet": dict(line="#dbcbf6", tint="#f7f1ff", ink="#6d28d9", solid="#7c3aed"),
    "lime":   dict(line="#d2e5b2", tint="#f7fceb", ink="#4d7c0f", solid="#65a30d"),
    "white":  dict(line="#e4e7f1", tint="#ffffff", ink="#0f172a", solid="#94a3b8"),
}

CSS = """
*{box-sizing:border-box;}
html,body{margin:0;padding:0;}
body{
  width:1440px;background:#f3f5fb;color:#0f172a;
  font-family:"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans CJK SC",system-ui,-apple-system,sans-serif;
  -webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums;
}
.canvas{position:relative;width:1440px;overflow:hidden;background:
  radial-gradient(1100px 520px at 78% -8%, #e9edff 0%, rgba(233,237,255,0) 62%),
  radial-gradient(900px 480px at -6% 104%, #eafaf5 0%, rgba(234,250,245,0) 60%),
  #f3f5fb;}
.head{position:absolute;left:56px;top:40px;width:1328px;}
.kicker{display:flex;align-items:center;gap:10px;font-size:12px;font-weight:700;letter-spacing:.2em;color:#4f46e5;text-transform:uppercase;}
.kicker .dot{width:7px;height:7px;border-radius:50%;background:#4f46e5;box-shadow:0 0 0 4px #dfe3ff;}
.kicker .fig-no{margin-left:2px;color:#8f97ad;letter-spacing:.14em;font-weight:600;}
h1{font-size:30px;line-height:1.18;margin:12px 0 7px;font-weight:750;letter-spacing:-.015em;color:#0b1226;}
.sub{font-size:14px;line-height:1.6;color:#5b6478;max-width:1180px;}
.hair{position:absolute;left:56px;top:158px;width:1328px;height:1px;background:linear-gradient(90deg,#d9def0 0%,#e8eaf4 55%,rgba(232,234,244,0) 100%);}
.foot{position:absolute;left:56px;right:56px;display:flex;justify-content:space-between;align-items:flex-end;font-size:10.5px;letter-spacing:.1em;color:#9aa3b8;}
.foot b{color:#7c87a1;font-weight:600;letter-spacing:.12em;}

/* ---------- 区域 ---------- */
.region{position:absolute;border-radius:26px;border:1.6px dashed var(--rl,#d5dbe8);
  background:linear-gradient(180deg,var(--rt,#f3f5fa) 0%,rgba(255,255,255,.55) 100%);}
.region-h{position:absolute;display:flex;align-items:center;gap:9px;font-size:12px;font-weight:750;
  letter-spacing:.16em;color:var(--ri,#334155);text-transform:uppercase;}
.region-h .bar{width:3px;height:14px;border-radius:2px;background:var(--rs,#55708f);}
.region-h .en{font-size:10px;letter-spacing:.14em;color:#9aa3b8;font-weight:600;text-transform:none;}

/* ---------- 卡片 ---------- */
.card{position:absolute;background:#fff;border:1.5px solid var(--tl,#e4e7f1);border-radius:16px;
  padding:15px 18px;box-shadow:0 6px 16px rgba(23,32,63,.055),0 1px 2px rgba(23,32,63,.04);overflow:hidden;}
.card .ch{display:flex;align-items:center;gap:9px;margin-bottom:5px;}
.card .num{flex:0 0 22px;width:22px;height:22px;border-radius:7px;background:var(--ts,#64748b);color:#fff;
  font-size:11.5px;font-weight:750;display:flex;align-items:center;justify-content:center;letter-spacing:0;}
.card .ct{font-size:15.5px;font-weight:750;color:#111a30;letter-spacing:-.01em;line-height:1.25;}
.card .tag{margin-left:auto;font-size:10px;font-weight:700;letter-spacing:.1em;color:var(--ti,#475569);
  background:var(--tt,#f1f4fa);border:1px solid var(--tl,#e4e7f1);padding:2.5px 8px;border-radius:999px;white-space:nowrap;}
.card .cs{font-size:11.2px;color:#8b94ab;line-height:1.4;margin:-2px 0 6px 31px;letter-spacing:.02em;}
.card .cb{display:flex;flex-direction:column;gap:2px;}
.card .ln{font-size:12.2px;line-height:1.48;color:#414c66;letter-spacing:.005em;}
.card .ln.sm{font-size:11.4px;color:#5b6478;}
.card .ln.tiny{font-size:10.7px;color:#6b758d;}
.card.center{align-items:center;text-align:center;display:flex;flex-direction:column;justify-content:center;}
.card.center .ch{justify-content:center;}
.card.ghost{background:rgba(255,255,255,.55);box-shadow:none;border-style:dashed;}
.mono{font-family:"SF Mono",ui-monospace,Menlo,Consolas,monospace;font-size:11px;background:#f2f4fa;
  border:1px solid #e2e6f1;border-radius:6px;padding:1px 5px;color:#3c4761;white-space:nowrap;letter-spacing:0;}
.k{color:#4338ca;font-weight:650;}
.kg{color:#0f766e;font-weight:650;}
.kr{color:#be123c;font-weight:650;}
.ka{color:#b45309;font-weight:650;}
.dim{color:#8b94ab;}
.hl{color:#0b1226;font-weight:650;}
.arrowln{display:flex;align-items:center;gap:5px;font-size:10.5px;color:#8b94ab;}
.code{position:absolute;background:#f6f7fb;border:1px solid #e6e9f2;border-radius:10px;padding:9px 12px;
  font-family:"SF Mono",ui-monospace,Menlo,Consolas,monospace;font-size:10.4px;line-height:1.7;
  color:#334155;white-space:pre;letter-spacing:0;overflow:hidden;}

/* ---------- 标签 / 图例 ---------- */
.pill{position:absolute;display:flex;align-items:center;gap:5px;padding:2px 7px;border-radius:999px;
  font-size:10.5px;font-weight:650;letter-spacing:.02em;background:#fff;border:1.4px solid var(--tl,#d5dbe8);
  color:var(--ti,#334155);box-shadow:0 2px 6px rgba(23,32,63,.10);white-space:nowrap;z-index:30;}
.pill .pc{width:18px;height:18px;border-radius:50%;background:var(--ts,#55708f);color:#fff;font-size:10.5px;
  font-weight:750;display:flex;align-items:center;justify-content:center;margin-left:-3px;}
.pill.plain{box-shadow:none;background:var(--tt,#f3f5fa);border-style:dashed;}
.legend{position:absolute;background:#fff;border:1.5px solid #e4e7f1;border-radius:16px;
  box-shadow:0 6px 16px rgba(23,32,63,.055);padding:14px 18px;display:grid;grid-template-columns:repeat(4,1fr);
  gap:5px 18px;}
.legend .li{display:flex;gap:7px;align-items:flex-start;font-size:10.8px;line-height:1.45;color:#4a5570;letter-spacing:.01em;}
.legend .li .pc{flex:0 0 15px;width:15px;height:15px;border-radius:50%;background:#4f46e5;color:#fff;font-size:9.5px;
  font-weight:750;display:flex;align-items:center;justify-content:center;margin-top:1px;}
.legend .li b{color:#1b2540;font-weight:700;}

/* ---------- 时序图 ---------- */
.actor{position:absolute;background:#fff;border:1.5px solid var(--tl,#e4e7f1);border-radius:13px;
  box-shadow:0 5px 14px rgba(23,32,63,.06);padding:8px 10px;text-align:center;z-index:6;}
.actor .an{font-size:13px;font-weight:750;color:#111a30;line-height:1.25;}
.actor .as{font-size:9.6px;color:#8b94ab;margin-top:2px;letter-spacing:.02em;}
.ph{position:absolute;display:flex;align-items:center;gap:8px;font-size:10.6px;font-weight:750;
  letter-spacing:.1em;color:#8b94ab;text-transform:uppercase;z-index:4;}
.ph .pnum{width:16px;height:16px;border-radius:50%;background:#e8ebf6;color:#4f46e5;font-size:9.5px;
  display:flex;align-items:center;justify-content:center;font-weight:750;}
.ph .pline{flex:1;height:1px;background:linear-gradient(90deg,#dfe3ef 60%,rgba(223,227,239,0) 100%);}
.snote{position:absolute;border:1.4px dashed var(--tl,#e4e7f1);border-radius:10px;background:var(--tt,#f8fafc);
  padding:7px 10px;font-size:10.8px;line-height:1.45;color:#414c66;z-index:5;}
.snote b{color:#111a30;}
.snote .sn-t{font-size:9.5px;font-weight:750;letter-spacing:.1em;text-transform:uppercase;color:var(--ti,#475569);margin-bottom:2px;}

/* ---------- 实体 ---------- */
.ent{position:absolute;background:#fff;border:1.5px solid var(--tl,#d5dbe8);border-radius:12px;overflow:hidden;
  box-shadow:0 6px 16px rgba(23,32,63,.06);}
.ent-h{padding:9px 12px;font-size:12.5px;font-weight:750;color:#111a30;background:var(--tt,#f3f5fa);
  border-bottom:1.4px solid var(--tl,#d5dbe8);display:flex;align-items:center;gap:7px;letter-spacing:.01em;}
.ent-h .et{font-size:8.6px;font-weight:700;letter-spacing:.12em;color:var(--ti,#55708f);margin-left:auto;text-transform:uppercase;}
.ent-b{padding:5px 0 7px;}
.ent-r{display:flex;justify-content:space-between;gap:8px;padding:2.6px 12px;font-size:10.9px;line-height:1.3;color:#414c66;}
.ent-r .fn{font-family:"SF Mono",ui-monospace,Menlo,monospace;font-size:10.2px;letter-spacing:0;}
.ent-r .ft{color:#9aa3b8;font-size:9.6px;white-space:nowrap;letter-spacing:.02em;}
.ent-r.pk .fn{color:#4338ca;font-weight:700;}
.ent-r.fk .fn{color:#0f766e;}
.ent-r.note{color:#8b94ab;font-size:10px;padding-top:4px;border-top:1px dashed #edf0f7;margin-top:4px;justify-content:flex-start;}

/* ---------- 时间轴 ---------- */
.track{position:absolute;height:2px;background:#d9deee;border-radius:2px;}
.tick{position:absolute;width:1.4px;background:#c3cadf;}
.tick-l{position:absolute;font-size:9.6px;color:#8b94ab;letter-spacing:.02em;text-align:center;}
.ev{position:absolute;width:12px;height:12px;border-radius:50%;background:#fff;border:2.6px solid #4f46e5;z-index:3;}
.ev.fill{background:#4f46e5;}
.win{position:absolute;height:22px;border-radius:6px;background:#eef0ff;border:1px solid #c9cdf9;}
.win.rose{background:#fff1f4;border-color:#f5c8d2;}
.box{position:absolute;background:#fff;border:1.5px solid #e4e7f1;border-radius:14px;
  box-shadow:0 6px 16px rgba(23,32,63,.055);padding:14px 16px;}

svg.layer{position:absolute;left:0;top:0;pointer-events:none;}
"""


def tstyle(tone: str, extra: str = "") -> str:
    t = TONES.get(tone, TONES["white"])
    return (f"--tl:{t['line']};--tt:{t['tint']};--ti:{t['ink']};--ts:{t['solid']};" + extra)


def _esc(s: str) -> str:
    return (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def _text_lines(text) -> list[str]:
    if isinstance(text, (list, tuple)):
        return [str(t) for t in text]
    return [text]


class Fig:
    """一张图：绝对定位的卡片 + SVG 箭头 + 标签，最后整体成 HTML。"""

    def __init__(self, num: int, kicker: str, title: str, sub: str, w: int = 1440):
        self.num = num
        self.kicker = kicker
        self.title = title
        self.sub = sub
        self.w = w
        self.regions: list[str] = []
        self.cards: list[str] = []
        self.svg_items: list[str] = []
        self.labels: list[str] = []
        self._markers: dict[str, str] = {}
        self.bottom = 0

    # ---------- 基础积木 ----------
    def _seen(self, y: float, extra: float = 0) -> None:
        self.bottom = max(self.bottom, y + extra)

    def region(self, x, y, w, h, title="", en="", tone="slate", dashed=True):
        t = TONES[tone]
        self.regions.append(
            f'<div class="region" style="left:{x}px;top:{y}px;width:{w}px;height:{h}px;'
            f'--rl:{t["line"]};--rt:{t["tint"]};--rs:{t["solid"]};--ri:{t["ink"]};'
            f'{"" if dashed else "border-style:solid;"}"></div>'
        )
        if title:
            en_html = f'<span class="en">{en}</span>' if en else ""
            self.labels.append(
                f'<div class="region-h" style="left:{x+22}px;top:{y+18}px;--ri:{t["ink"]};--rs:{t["solid"]};">'
                f'<span class="bar"></span>{title}{en_html}</div>'
            )
        self._seen(y, h)

    def card(self, x, y, w, h=None, title="", lines=(), tone="white", sub=None, tag=None,
             num=None, center=False, pad=16, title_size=None, line_cls="", cls="", radius=16,
             inner_align="left"):
        lines = _text_lines(lines) if lines else []
        if h is None:
            h = pad * 2 + (24 if title else 0) + (16 if sub else 0) + len(lines) * 19
        style = tstyle(tone, f"left:{x}px;top:{y}px;width:{w}px;height:{h}px;border-radius:{radius}px;")
        if cls:
            style += ""
        body = [f'<div class="card {"center" if center else ""} {cls}" style="{style}">']
        if title:
            n = f'<span class="num">{num}</span>' if num else ""
            tg = f'<span class="tag">{tag}</span>' if tag else ""
            ts = f'font-size:{title_size}px;' if title_size else ""
            if center:
                body.append(f'<div class="ch">{n}<span class="ct" style="{ts}">{title}</span>{tg}</div>')
            else:
                body.append(f'<div class="ch">{n}<span class="ct" style="{ts}">{title}</span>{tg}</div>')
        if sub:
            body.append(f'<div class="cs">{sub}</div>')
        if lines:
            lc = f" {line_cls}" if line_cls else ""
            body.append('<div class="cb">')
            for ln in lines:
                body.append(f'<div class="ln{lc}">{ln}</div>')
            body.append("</div>")
        body.append("</div>")
        self.cards.append("".join(body))
        self._seen(y, h)
        return y + h

    def entity(self, x, y, w, name, en="", fields=(), tone="slate", note=None):
        """字段：(name, type, flag) flag in {'', 'pk', 'fk'}；返回底边 y。"""
        t = TONES[tone]
        row_h = 20.5
        h = 40 + len(fields) * row_h + (18 if note else 0) + 8
        out = [f'<div class="ent" style="left:{x}px;top:{y}px;width:{w}px;height:{h}px;'
               f'--tl:{t["line"]};--tt:{t["tint"]};--ti:{t["ink"]};">']
        out.append(f'<div class="ent-h"><span>{name}</span><span class="et">{en}</span></div><div class="ent-b">')
        for f in fields:
            fn, ft, flag = (list(f) + ["", ""])[:3]
            out.append(f'<div class="ent-r {flag}"><span class="fn">{fn}</span><span class="ft">{ft}</span></div>')
        if note:
            out.append(f'<div class="ent-r note">{note}</div>')
        out.append("</div></div>")
        self.cards.append("".join(out))
        self._seen(y, h)
        return y + h

    # ---------- 箭头 ----------
    def _marker(self, color: str) -> str:
        slug = color.replace("#", "")
        if slug not in self._markers:
            self._markers[slug] = color
        return f"ah-{slug}"

    @staticmethod
    def _rounded(pts, r=9.0):
        if len(pts) < 2:
            return ""
        d = [f"M {pts[0][0]:.1f} {pts[0][1]:.1f}"]
        for i in range(1, len(pts) - 1):
            p0, p1, p2 = pts[i - 1], pts[i], pts[i + 1]
            v1 = (p0[0] - p1[0], p0[1] - p1[1])
            v2 = (p2[0] - p1[0], p2[1] - p1[1])
            l1 = max((v1[0] ** 2 + v1[1] ** 2) ** 0.5, 1e-6)
            l2 = max((v2[0] ** 2 + v2[1] ** 2) ** 0.5, 1e-6)
            rr = min(r, l1 / 2, l2 / 2)
            a = (p1[0] + v1[0] / l1 * rr, p1[1] + v1[1] / l1 * rr)
            b = (p1[0] + v2[0] / l2 * rr, p1[1] + v2[1] / l2 * rr)
            d.append(f"L {a[0]:.1f} {a[1]:.1f}")
            d.append(f"Q {p1[0]:.1f} {p1[1]:.1f} {b[0]:.1f} {b[1]:.1f}")
        d.append(f"L {pts[-1][0]:.1f} {pts[-1][1]:.1f}")
        return " ".join(d)

    def arrow(self, pts, tone="slate", dashed=False, width=2.0, begin=False, end=True,
              curve=False, opacity=1.0):
        if isinstance(tone, str) and tone in TONES:
            color = TONES[tone]["solid"]
        else:
            color = tone
        marker = self._marker(color)
        if curve and len(pts) == 3:
            d = f"M {pts[0][0]:.1f} {pts[0][1]:.1f} Q {pts[1][0]:.1f} {pts[1][1]:.1f} {pts[2][0]:.1f} {pts[2][1]:.1f}"
        elif curve and len(pts) == 4:
            d = (f"M {pts[0][0]:.1f} {pts[0][1]:.1f} C {pts[1][0]:.1f} {pts[1][1]:.1f} "
                 f"{pts[2][0]:.1f} {pts[2][1]:.1f} {pts[3][0]:.1f} {pts[3][1]:.1f}")
        else:
            d = self._rounded(pts)
        dash = ' stroke-dasharray="6 6"' if dashed else ""
        self.svg_items.append(
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round"'
            f'{dash} opacity="{opacity}" marker-end="url(#{marker})"'
            + (f' marker-start="url(#{marker})"' if begin else "") + "/>"
        )

    def line(self, pts, tone="slate", width=1.4, dashed=False, opacity=1.0, curve=False):
        if isinstance(tone, str) and tone in TONES:
            color = TONES[tone]["solid"]
        else:
            color = tone
        if curve and len(pts) == 3:
            d = f"M {pts[0][0]:.1f} {pts[0][1]:.1f} Q {pts[1][0]:.1f} {pts[1][1]:.1f} {pts[2][0]:.1f} {pts[2][1]:.1f}"
        else:
            d = self._rounded(pts)
        dash = ' stroke-dasharray="5 6"' if dashed else ""
        self.svg_items.append(
            f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round"'
            f'{dash} opacity="{opacity}"/>'
        )

    def raw(self, html: str) -> None:
        self.cards.append(html)

    def pill(self, x, y, text, tone="white", num=None, anchor="center", dashed=False, size=10.5):
        t = TONES.get(tone, TONES["white"])
        tr = "translate(-50%,-50%)" if anchor == "center" else "translate(0,-50%)"
        n = f'<span class="pc">{num}</span>' if num is not None else ""
        self.labels.append(
            f'<div class="pill {"plain" if dashed else ""}" style="left:{x}px;top:{y}px;transform:{tr};'
            f'{tstyle(tone)}font-size:{size}px;">{n}{text}</div>'
        )

    def legend(self, x, y, w, items, tone="white", cols=4):
        t = TONES.get(tone, TONES["white"])
        lis = []
        for it in items:
            n, txt = it[0], it[1]
            lis.append(f'<div class="li"><span class="pc">{n}</span><span>{txt}</span></div>')
        self.cards.append(
            f'<div class="legend" style="left:{x}px;top:{y}px;width:{w}px;{tstyle(tone)}'
            f'grid-template-columns:repeat({cols},1fr);">' + "".join(lis) + "</div>"
        )
        self._seen(y, 14 + 0)

    # ---------- 时序图 ----------
    def sequence(self, x, y, w, actors, events, head_h=62, note_w=320):
        n = len(actors)
        lane = w / n
        centers = [x + lane * (i + 0.5) for i in range(n)]
        # 预扫描：算每段高度
        def ev_h(ev):
            t = ev["t"]
            lines = ev.get("lines") or len(_text_lines(ev.get("text", "")))
            if t == "msg":
                return 15 * lines + 30
            if t == "self":
                return 28 + 18 * lines + 16
            if t == "note":
                return 28 + 18 * lines + 16
            if t == "phase":
                return 44
            if t == "gap":
                return ev.get("h", 10)
            return 30

        total = sum(ev_h(e) for e in events)
        bottom = y + head_h + 10 + total + 6
        # 生命线
        for i, cx in enumerate(centers):
            self.svg_items.append(
                f'<path d="M {cx:.1f} {y+head_h+6:.1f} L {cx:.1f} {bottom-4:.1f}" '
                f'fill="none" stroke="#cbd3e4" stroke-width="1.4" stroke-dasharray="3 6"/>'
            )
        # 角色头
        hw = min(lane - 16, 232)
        for i, a in enumerate(actors):
            tone = a.get("tone", "white")
            self.cards.append(
                f'<div class="actor" style="left:{centers[i]-hw/2:.1f}px;top:{y}px;width:{hw:.1f}px;'
                f'height:{head_h}px;{tstyle(tone)}">'
                f'<div class="an">{a["name"]}</div><div class="as">{a.get("sub","")}</div></div>'
            )
        cy = y + head_h + 10
        for ev in events:
            t = ev["t"]
            if t == "gap":
                cy += ev.get("h", 10)
                continue
            if t == "phase":
                self.labels.append(
                    f'<div class="ph" style="left:{x}px;top:{cy+8}px;width:{w}px;">'
                    f'<span class="pnum">{ev.get("num","·")}</span><span>{ev["text"]}</span>'
                    f'<span class="pline"></span></div>'
                )
                cy += 44
                continue
            lines = _text_lines(ev.get("text", ""))
            if t == "msg":
                a, b = ev["a"], ev["b"]
                x1, x2 = centers[a], centers[b]
                tone = ev.get("tone", "slate")
                dashed = ev.get("dashed", False)
                ly = cy + 8 + len(lines) * 15
                tw = abs(x2 - x1) - 8
                left = min(x1, x2) + 4
                self.cards.append(
                    f'<div class="clip" style="position:absolute;left:{left}px;top:{cy}px;width:{tw}px;'
                    f'text-align:center;font-size:11px;line-height:1.42;color:#3d4863;z-index:5;">'
                    + "<br>".join(lines) + "</div>"
                )
                pad = 4
                if x2 > x1:
                    pts = [(x1 + pad, ly), (x2 - pad, ly)]
                else:
                    pts = [(x1 - pad, ly), (x2 + pad, ly)]
                self.arrow(pts, tone=tone, dashed=dashed, width=1.8)
                if ev.get("tag"):
                    self.pill((x1 + x2) / 2, ly - 9, ev["tag"], tone="white", num=ev.get("num"))
                cy += 15 * len(lines) + 30
            elif t == "self":
                a = ev["a"]
                cx = centers[a]
                tone = ev.get("tone", "slate")
                lines = _text_lines(ev.get("text", ""))
                hh = 28 + 18 * len(lines)
                if cx + 20 + note_w < x + w:
                    bx = cx + 20
                else:
                    bx = cx - 20 - note_w
                self.cards.append(
                    f'<div class="snote" style="left:{bx:.1f}px;top:{cy}px;width:{note_w}px;'
                    f'height:{hh}px;{tstyle(tone)}">'
                    + (f'<div class="sn-t">{ev["title"]}</div>' if ev.get("title") else "")
                    + f'<div>{"<br>".join(lines)}</div></div>'
                )
                end_x = bx if bx > cx else bx + note_w
                self.arrow([(cx, cy + 12), (end_x, cy + 12)],
                           tone=tone, width=1.5, dashed=True)
                cy += hh + 16
            elif t == "note":
                a, b = ev.get("a", 0), ev.get("b", n - 1)
                left = centers[a] - lane / 2 + 12
                right = centers[b] + lane / 2 - 12
                tone = ev.get("tone", "amber")
                hh = 28 + 18 * len(lines)
                self.cards.append(
                    f'<div class="snote" style="left:{left:.1f}px;top:{cy}px;width:{right-left:.1f}px;'
                    f'height:{hh}px;{tstyle(tone)}">'
                    + (f'<div class="sn-t">{ev["title"]}</div>' if ev.get("title") else "")
                    + f'<div>{"<br>".join(lines)}</div></div>'
                )
                cy += hh + 16
        self._seen(bottom, 10)
        return bottom

    # ---------- 输出 ----------
    def render(self) -> str:
        H = int(max(self.bottom + 88, 640))
        markers = []
        for slug, color in self._markers.items():
            markers.append(
                f'<marker id="ah-{slug}" viewBox="0 0 10 10" refX="8.6" refY="5" markerWidth="6.2" '
                f'markerHeight="6.2" orient="auto-start-reverse">'
                f'<path d="M0.5,0.8 L9.6,5 L0.5,9.2 z" fill="{color}"/></marker>'
            )
        svg = (f'<svg class="layer" width="{self.w}" height="{H}" viewBox="0 0 {self.w} {H}">'
               f'<defs>{"".join(markers)}</defs>{"".join(self.svg_items)}</svg>')
        head = (f'<div class="head"><div class="kicker"><span class="dot"></span>'
                f'{self.kicker}<span class="fig-no">FIG {self.num:02d} / 10</span></div>'
                f'<h1>{self.title}</h1><div class="sub">{self.sub}</div></div>'
                f'<div class="hair"></div>')
        foot = (f'<div class="foot" style="top:{H-34}px;"><span><b>HEARTBEAT</b> · 心跳调度 · 用爱校准每一次定时</span>'
                f'<span>2026.12 · 供审核</span></div>')
        return (f'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
                f'<title>{self.title} · 图 {self.num:02d}</title><style>{CSS}</style></head><body>'
                f'<div class="canvas" style="height:{H}px;">{head}'
                f'{"".join(self.regions)}{svg}{"".join(self.cards)}{"".join(self.labels)}{foot}'
                f'</div></body></html>')

    def shot(self, html_path: Path, png_path: Path) -> tuple[int, int]:
        html_path.write_text(self.render(), encoding="utf-8")
        H = _height_of(html_path.read_text(encoding="utf-8"))
        cmd = [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-sandbox",
               "--force-device-scale-factor=2", f"--window-size={self.w},{H}",
               f"--screenshot={png_path}", html_path.as_uri()]
        subprocess.run(cmd, check=True, capture_output=True, timeout=120)
        return self.w * 2, H * 2


def _height_of(html: str) -> int:
    import re
    m = re.search(r'<div class="canvas" style="height:(\d+)px;">', html)
    if not m:
        raise ValueError("canvas height not found")
    return int(m.group(1))


def screenshot(html_path: Path, png_path: Path, w: int, h: int) -> None:
    cmd = [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-sandbox",
           "--force-device-scale-factor=2", f"--window-size={w},{h}",
           f"--screenshot={png_path}", html_path.as_uri()]
    subprocess.run(cmd, check=True, capture_output=True, timeout=180)
