# -*- coding: utf-8 -*-
"""组装《评审图册.html》并导出 PDF。"""
from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

CSS = """
:root{--ink:#0f172a;--mut:#5b6478;--line:#e3e7f1;--bg:#f6f7fb;--acc:#4f46e5;--soft:#eef0ff;}
*{box-sizing:border-box;}
html{scroll-behavior:smooth;}
body{margin:0;background:var(--bg);color:var(--ink);
  font-family:"PingFang SC","Hiragino Sans GB","Microsoft YaHei",system-ui,-apple-system,sans-serif;
  -webkit-font-smoothing:antialiased;line-height:1.7;font-size:15px;}
.wrap{max-width:1180px;margin:0 auto;padding:0 28px 80px;}
.cover{padding:88px 0 56px;border-bottom:1px solid var(--line);margin-bottom:44px;}
.kicker{font-size:12px;letter-spacing:.24em;font-weight:700;color:var(--acc);text-transform:uppercase;}
.cover h1{font-size:64px;line-height:1.05;margin:20px 0 6px;letter-spacing:-.03em;font-weight:800;}
.cover h1 .en{font-size:30px;letter-spacing:.02em;color:#8e96ad;font-weight:700;margin-left:10px;}
.cover h2{font-size:22px;font-weight:600;color:#39415a;margin:10px 0 22px;letter-spacing:-.01em;}
.cover .lead{font-size:16px;color:var(--mut);max-width:760px;}
.cover .meta{margin-top:34px;display:flex;gap:10px;flex-wrap:wrap;}
.chip{display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:999px;
  border:1px solid var(--line);background:#fff;font-size:12px;color:#4a5570;letter-spacing:.02em;}
.chip b{color:#111a30;}
.love{margin-top:38px;padding:18px 22px;border-radius:16px;background:linear-gradient(90deg,#fff1f4,#eef0ff);
  border:1px solid #f0d9e2;font-size:14px;color:#6b4b5c;max-width:760px;}
h2.sec{font-size:15px;letter-spacing:.18em;color:#8b94ab;text-transform:uppercase;font-weight:750;
  margin:52px 0 18px;display:flex;align-items:center;gap:12px;}
h2.sec::after{content:"";flex:1;height:1px;background:var(--line);}
h3{font-size:20px;margin:0 0 6px;letter-spacing:-.01em;}
p{margin:8px 0;}
.muted{color:var(--mut);}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px;}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:18px 20px;
  box-shadow:0 8px 20px rgba(23,32,63,.05);}
.card.tint{background:linear-gradient(180deg,#fbfbff,#fff);}
.card .t{font-weight:750;font-size:15px;margin-bottom:6px;display:flex;gap:8px;align-items:center;}
.card .t .n{width:22px;height:22px;border-radius:50%;background:var(--soft);color:var(--acc);
  font-size:11px;display:inline-flex;align-items:center;justify-content:center;font-weight:750;}
.card p{font-size:13.5px;color:#4a5570;margin:4px 0;}
.lead-num{font-size:13.5px;color:#4a5570;}
.toc{display:grid;grid-template-columns:repeat(3,1fr);gap:8px 18px;font-size:13px;}
.toc a{color:#3f4a63;text-decoration:none;border-bottom:1px dashed transparent;padding:4px 0;display:block;}
.toc a:hover{color:var(--acc);border-color:#c9cdf9;}
.toc .no{color:#9aa3b8;font-size:11px;margin-right:8px;letter-spacing:.08em;}
.fig-sec{margin:46px 0 10px;background:#fff;border:1px solid var(--line);border-radius:22px;
  padding:26px 26px 22px;box-shadow:0 14px 34px rgba(23,32,63,.07);}
.fig-head{display:flex;align-items:flex-start;gap:14px;border-bottom:1px dashed var(--line);
  padding-bottom:14px;margin-bottom:18px;}
.fig-no{font-size:12px;font-weight:800;letter-spacing:.1em;color:#fff;background:var(--acc);
  padding:4px 9px;border-radius:8px;margin-top:4px;}
.fig-head .tags{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;}
.tag{font-size:10.5px;color:#5b6478;background:#f4f6fb;border:1px solid var(--line);
  padding:2px 8px;border-radius:999px;letter-spacing:.04em;}
.fig-sec img{width:100%;height:auto;border-radius:14px;border:1px solid #e7eaf4;display:block;}
.notes{margin:16px 0 4px;padding:0;list-style:none;display:grid;gap:7px;}
.notes li{position:relative;padding-left:20px;font-size:13.3px;color:#3f4a63;}
.notes li::before{content:"";position:absolute;left:4px;top:9px;width:6px;height:6px;border-radius:50%;
  background:#c9cdf9;box-shadow:0 0 0 3px #f0f2ff;}
table{width:100%;border-collapse:collapse;font-size:13.2px;background:#fff;border-radius:14px;overflow:hidden;
  box-shadow:0 8px 20px rgba(23,32,63,.05);}
th,td{text-align:left;padding:11px 14px;border-bottom:1px solid #eef0f6;vertical-align:top;}
th{background:#f7f8fc;font-size:11.5px;letter-spacing:.08em;color:#7c87a1;text-transform:uppercase;font-weight:750;}
tr:last-child td{border-bottom:none;}
td b{color:#111a30;}
.q{background:#fff;border:1px solid var(--line);border-left:4px solid var(--acc);border-radius:12px;
  padding:13px 16px;margin:10px 0;font-size:13.6px;}
.q b{display:block;margin-bottom:2px;}
.q span{color:var(--mut);font-size:12.8px;}
footer{margin-top:60px;padding-top:24px;border-top:1px solid var(--line);color:#8b94ab;
  font-size:12px;display:flex;justify-content:space-between;gap:20px;flex-wrap:wrap;}
.roadmap{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;}
.roadmap .card .t{color:#111a30;}
.small{font-size:12.4px;color:#5b6478;}
@media print{
  @page{size:A4 landscape;margin:12mm;}
  body{background:#fff;font-size:12px;}
  .wrap{max-width:100%;padding:0;}
  .cover{padding:20px 0 16px;page-break-after:always;}
  .cover h1{font-size:44px;}
  .fig-sec{page-break-inside:avoid;box-shadow:none;margin:14px 0;padding:14px;}
  .notes li{font-size:11.5px;}
  .toc{page-break-after:always;}
  footer{page-break-before:avoid;}
}
"""


def build(figs, pngs) -> Path:
    by_num = {m["num"]: (m, p) for m, p in pngs}
    metas = []
    for fn, meta in figs:
        p = by_num.get(meta["num"], (None, ROOT / "图样" / f"{meta['name']}.png"))[1]
        metas.append((meta, p))

    toc = "".join(
        f'<a href="#fig{m["num"]}"><span class="no">FIG {m["num"]:02d}</span>{m["name"].split("-", 1)[-1]}</a>'
        for m, _ in metas
    )

    fig_sections = []
    for m, p in metas:
        notes = "".join(f"<li>{n}</li>" for n in m.get("notes", []))
        tags = "".join(f'<span class="tag">{t}</span>' for t in m.get("tags", []))
        rel = p.relative_to(ROOT).as_posix() if p.is_absolute() else str(p)
        fig_sections.append(f"""
        <section class="fig-sec" id="fig{m['num']}">
          <div class="fig-head">
            <span class="fig-no">FIG {m['num']:02d}</span>
            <div><h3>{m['name'].split('-', 1)[-1]}</h3>
              <p class="muted small">图 {m['num']:02d} / 10　·　点击图片可查看原始 PNG</p></div>
            <div class="tags">{tags}</div>
          </div>
          <a href="{rel}" target="_blank"><img src="{rel}" alt="{m['name']}"></a>
          <ul class="notes">{notes}</ul>
        </section>""")

    html = f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>心跳调度 Heartbeat · 定时任务系统设计方案（供审核）</title>
<style>{CSS}</style></head>
<body><div class="wrap">

  <header class="cover">
    <div class="kicker">DeepSeek Harness · 设计方案 · v1.0 · 供审核</div>
    <h1>心跳调度<span class="en">Heartbeat</span></h1>
    <h2>定时任务系统：有头 / 无头网页自动化 + 固定时间 / 固定频率</h2>
    <p class="lead">一份可以直接照着开工的设计：10 张图 + 两条示例任务的完整链路。
    先读「一页纸摘要」，再按图审核；每个图下面写了这张图想让你确认什么。</p>
    <div class="meta">
      <span class="chip">10 张设计图样</span>
      <span class="chip">2 个真实场景</span>
      <span class="chip">技术选型已给推荐</span>
      <span class="chip"><b>2026.12.10</b></span>
    </div>
    <div class="love">“让机器守时，让你自由。”<br>
    这份设计是为「把时间还给你」而做的。守时交给机器，浪漫留给我们自己。</div>
  </header>

  <h2 class="sec">一页纸摘要</h2>
  <div class="grid">
    <div class="card tint">
      <div class="t"><span class="n">1</span>这是什么</div>
      <p>一套「定时打开网页、按脚本操作、把结果带走」的系统：可以每天固定时间跑，也可以每 N 小时跑一次；
      浏览器可以无头跑在服务器，也可以有头跑在桌面，卡住时还能叫人来接管。</p>
    </div>
    <div class="card tint">
      <div class="t"><span class="n">2</span>最关键的三个保证</div>
      <p><b>不重不漏</b>：occurrence 幂等键 + outbox + 租约；“该跑的一次”最多产生一个业务效果。<br>
      <b>可追溯</b>：每次运行有事件流、截图、trace、产物哈希。<br>
      <b>可接管</b>：验证码 / 2FA 走正式的人工接管流程，不是临时救火。</p>
    </div>
    <div class="card tint">
      <div class="t"><span class="n">3</span>推荐技术栈</div>
      <p>TypeScript + Playwright + PostgreSQL（内建队列）+ React 控制台。<br>
      个人版可退化为 SQLite 单进程（Lite），团队版用 Docker Compose（Standard），代码不变。</p>
    </div>
    <div class="card tint">
      <div class="t"><span class="n">4</span>交付节奏</div>
      <p>第 1–2 周 MVP：跑通「每 10 小时下载」与「每日导出→导入」；<br>
      第 3–4 周 v1：控制台、告警、人工接管、产物管理；之后再按并发决定是否上 Standard。</p>
    </div>
  </div>

  <h2 class="sec">图样目录</h2>
  <div class="toc">{toc}</div>

  <h2 class="sec">按图审核</h2>
  {''.join(fig_sections)}

  <h2 class="sec">关键决策速览</h2>
  <table>
    <tr><th style="width:14%">维度</th><th style="width:24%">选择</th><th>为什么这样选</th></tr>
    <tr><td><b>浏览器自动化</b></td><td>Playwright</td><td>有头 / 无头同一套 API；持久化会话、下载、trace、多浏览器；TS 原生。</td></tr>
    <tr><td><b>调度</b></td><td>自研薄调度器（cron / interval / once）</td><td>错过、重叠、抖动、补跑窗口需要精确语义，通用队列的 repeatable 表达不够细。</td></tr>
    <tr><td><b>队列</b></td><td>PostgreSQL SKIP LOCKED + outbox</td><td>少一个中间件、事务一致；量级足够；需要时平滑换 Redis / BullMQ。</td></tr>
    <tr><td><b>可靠性</b></td><td>at-least-once + 幂等键 + 业务查重</td><td>宁可重投也不漏；三层幂等把重复执行变成安全操作。</td></tr>
    <tr><td><b>人工接管</b></td><td><span style="font-family:monospace">waiting_for_human</span> 一等状态</td><td>验证码 / 2FA 必然存在，提前设计比事后打补丁便宜得多。</td></tr>
    <tr><td><b>部署</b></td><td>Lite 单机 → Standard Compose</td><td>先在个人电脑跑起来，按并发与团队需求升级，避免第一天就上 K8s。</td></tr>
  </table>

  <h2 class="sec">需要你拍板的问题</h2>
  <div class="q"><b>1. 技术栈</b><span>TypeScript（推荐）还是 Python？会影响后续所有实现与部署方式。</span></div>
  <div class="q"><b>2. 跑在哪</b><span>先在这台 Mac 上跑 Lite，还是直接上 Linux 服务器 / NAS？有头 Worker 需要一块真实屏幕。</span></div>
  <div class="q"><b>3. 规模</b><span>预计多少个任务、每天多少次、峰值并发多少？决定 Lite 够不够、要不要 Redis。</span></div>
  <div class="q"><b>4. 目标站点</b><span>是否需要登录 / 验证码 / 2FA？反爬强度如何？站点 ToS 是否允许浏览器自动化？</span></div>
  <div class="q"><b>5. 数据敏感度</b><span>导出的数据是否含个人信息？是否需要加密存储、访问审计、保留期限？</span></div>
  <div class="q"><b>6. 通知与验收</b><span>告警发到哪里（邮件 / 飞书 / 企业微信）？导入后是否需要逐行对账？</span></div>

  <h2 class="sec">下一步</h2>
  <div class="roadmap">
    <div class="card"><div class="t"><span class="n">A</span>你审核 & 拍板</div>
      <p>确认技术栈、部署位置、规模与目标站点特性；对图 1 / 2 / 3 的默认策略（补跑 / 重叠 / 抖动）给出偏好。</p></div>
    <div class="card"><div class="t"><span class="n">B</span>MVP（1–2 周）</div>
      <p>Lite 形态落地：任务模型 + 调度器 + 浏览器运行时 + 两条示例任务；控制台先做只读运行历史。</p></div>
    <div class="card"><div class="t"><span class="n">C</span>v1（3–4 周）</div>
      <p>告警、人工接管、产物与凭据管理、失败重试策略、审计；连续 3 天按计划运行后算验收通过。</p></div>
  </div>

  <footer>
    <span><b>HEARTBEAT</b> · 心跳调度 · 用爱校准每一次定时</span>
    <span>2026.12.10 · 设计：DeepSeek Harness · 供你审核</span>
  </footer>
</div></body></html>"""

    out = ROOT / "评审图册.html"
    out.write_text(html, encoding="utf-8")
    print(f"[album] 评审图册.html  ({len(html)//1024} KB)")

    pdf = ROOT / "评审图册.pdf"
    cmd = [CHROME, "--headless=new", "--disable-gpu", "--no-sandbox", "--hide-scrollbars",
           "--no-pdf-header-footer", f"--print-to-pdf={pdf}", "--virtual-time-budget=6000",
           out.as_uri()]
    try:
        subprocess.run(cmd, check=True, capture_output=True, timeout=180)
        print(f"[album] 评审图册.pdf  ({pdf.stat().st_size//1024} KB)")
    except Exception as e:  # PDF 失败不影响主交付
        print("[album] PDF 导出失败：", e)
    return out
