// 演示站点 A / B：用于本地端到端验证两条示例任务（真实站点只需改 config 里的选择器）
// A 站：登录 → 导出 CSV / 下载报表；B 站：登录 → 上传 CSV → 返回导入结果（按日期幂等）
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Db } from "./db.ts";

const USERS: Record<string, { password: string; cookie: string }> = {
  siteA: { password: "demo-a", cookie: "hb_demo_siteA" },
  siteB: { password: "demo-b", cookie: "hb_demo_siteB" },
};
const USERNAMES = { siteA: "alice", siteB: "bob" } as const;

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => {
      data += c;
      if (data.length > 5_000_000) reject(new Error("body too large"));
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k) out[k] = v.join("=");
  }
  return out;
}

function sendHtml(res: ServerResponse, html: string, status = 200): void {
  res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
  res.end(html);
}
function sendJson(res: ServerResponse, data: any, status = 200): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}
function redirect(res: ServerResponse, location: string): void {
  res.writeHead(303, { location });
  res.end();
}
function requireAuth(req: IncomingMessage, res: ServerResponse, site: "siteA" | "siteB"): boolean {
  const cookies = parseCookies(req);
  const expected = USERS[site].cookie;
  const value = cookies[expected];
  if (value !== USERNAMES[site]) {
    res.writeHead(302, { location: `/demo/${site}/login` });
    res.end();
    return false;
  }
  return true;
}

const PAGE_CSS = `
*{box-sizing:border-box}
body{margin:0;background:#f3f5fb;color:#0f172a;font-family:"PingFang SC","Hiragino Sans GB",system-ui,sans-serif;line-height:1.7}
.top{display:flex;align-items:center;gap:14px;padding:16px 40px;background:#fff;border-bottom:1px solid #e4e7f1}
.brand{font-weight:800;letter-spacing:-.01em}
.badge{font-size:11px;letter-spacing:.12em;color:#4f46e5;background:#eef0ff;border:1px solid #c9cdf9;padding:2px 10px;border-radius:999px}
.wrap{max-width:980px;margin:40px auto;padding:0 24px}
.card{background:#fff;border:1px solid #e4e7f1;border-radius:18px;box-shadow:0 10px 28px rgba(23,32,63,.06);padding:28px 30px}
h1{font-size:26px;margin:0 0 8px;letter-spacing:-.01em}
p.sub{color:#5b6478;margin:0 0 22px}
label{display:block;font-size:13px;color:#5b6478;margin:12px 0 6px}
input[type=text],input[type=password],input[type=date]{width:100%;padding:10px 12px;border:1px solid #d9deea;border-radius:10px;font-size:14px;background:#fbfcff}
button,a.btn{display:inline-flex;align-items:center;gap:8px;margin-top:18px;padding:10px 18px;border:0;border-radius:10px;background:#4f46e5;color:#fff;font-size:14px;font-weight:650;cursor:pointer;text-decoration:none}
a.btn.ghost{background:#fff;color:#4338ca;border:1px solid #c9cdf9}
.result{margin-top:18px;padding:14px 16px;border-radius:12px;background:#f0fdf9;border:1px solid #b9e4dc;color:#0f766e;font-size:14px;min-height:22px}
.err{margin-top:14px;color:#be123c;font-size:13px}
ul{color:#3f4a63}
.small{font-size:12.5px;color:#8b94ab}
`;

function layout(title: string, body: string): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title} · 演示站点</title><style>${PAGE_CSS}</style></head>
<body><div class="top"><span class="brand">演示站点 ${title}</span><span class="badge">DEMO</span></div>
<div class="wrap"><div class="card">${body}</div></div></body></html>`;
}

function loginPage(site: "siteA" | "siteB", error = ""): string {
  const name = site === "siteA" ? "A 站 · 导出源" : "B 站 · 导入目标";
  return layout(name, `
    <h1>${name}</h1>
    <p class="sub">演示用登录页面。凭据写在 <code>config/secrets.json</code>（权限 600）。</p>
    <form method="POST" action="/demo/${site}/login">
      <label for="username">账号</label>
      <input id="username" type="text" name="username" autocomplete="username" />
      <label for="password">密码</label>
      <input id="password" type="password" name="password" autocomplete="current-password" />
      <button id="login-btn" type="submit">登 录</button>
      ${error ? `<div class="err">${error}</div>` : ""}
    </form>
    <p class="small">演示账号：${USERNAMES[site]} / demo-${site === "siteA" ? "a" : "b"}</p>
  `);
}

function yesterday(): string {
  const d = new Date(Date.now() - 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function exportCsv(date: string): string {
  const rows = ["日期,订单号,金额"];
  for (let i = 1; i <= 5; i++) {
    rows.push(`${date},A-${String(i).padStart(4, "0")},${(100 + i * 13.5).toFixed(2)}`);
  }
  return rows.join("\n") + "\n";
}

function reportCsv(): string {
  const rows = ["日期,指标,数值"];
  for (let i = 1; i <= 3; i++) rows.push(`2026-12-${String(10 + i).padStart(2, "0")},指标-${i},${i * 42}`);
  return rows.join("\n") + "\n";
}

export async function handleDemo(req: IncomingMessage, res: ServerResponse, db: Db, renderIndex: () => string): Promise<boolean> {
  const url = new URL(req.url || "/", "http://localhost");
  const p = url.pathname;
  if (!p.startsWith("/demo")) return false;
  const site = p.startsWith("/demo/siteB") ? "siteB" : p.startsWith("/demo/siteA") ? "siteA" : null;

  if (p === "/demo" || p === "/demo/") {
    sendHtml(res, renderIndex());
    return true;
  }

  // 登录 / 登出
  if (site && p === `/demo/${site}/login` && req.method === "GET") {
    const cookies = parseCookies(req);
    if (cookies[USERS[site].cookie] === USERNAMES[site]) {
      redirect(res, `/demo/${site}/`);
      return true;
    }
    sendHtml(res, loginPage(site));
    return true;
  }
  if (site && p === `/demo/${site}/login` && req.method === "POST") {
    const body = await readBody(req);
    const params = new URLSearchParams(body);
    const username = params.get("username") || "";
    const password = params.get("password") || "";
    if (username === USERNAMES[site] && password === USERS[site].password) {
      res.writeHead(303, {
        location: `/demo/${site}/`,
        "set-cookie": `${USERS[site].cookie}=${username}; Path=/; HttpOnly; SameSite=Lax`,
      });
      res.end();
    } else {
      sendHtml(res, loginPage(site, "账号或密码错误（演示账号见页面底部）"), 401);
    }
    return true;
  }

  if (site && !requireAuth(req, res, site)) return true;

  // ---------------- A 站 ----------------
  if (site === "siteA") {
    if (p === "/demo/siteA/" || p === "/demo/siteA") {
      sendHtml(res, layout("A 站 · 导出源", `
        <h1 id="dashboard">A 站工作台</h1>
        <p class="sub">这里是「数据源」：定时任务会登录后导出 CSV，或下载报表文件。</p>
        <ul>
          <li><a href="/demo/siteA/export">导出中心</a>（按日期导出 CSV）</li>
          <li><a href="/demo/siteA/reports">报表下载</a>（下载本地归档文件）</li>
        </ul>
        <p class="small">当前会话：${USERNAMES.siteA}（登录态由 storage_state 复用）</p>
      `));
      return true;
    }
    if (p === "/demo/siteA/export") {
      const d = yesterday();
      sendHtml(res, layout("A 站 · 导出中心", `
        <h1 id="export-page">导出中心</h1>
        <p class="sub">选择业务日期后点击「导出 CSV」——演示任务会把它导入 B 站，导入完成后临时文件会被删除。</p>
        <label for="date">业务日期</label>
        <input id="date" type="date" value="${d}" />
        <a id="export-btn" class="btn" href="/demo/siteA/export.csv?date=${d}" download>导出 CSV</a>
        <script>
          const input = document.getElementById('date');
          const btn = document.getElementById('export-btn');
          function sync(){ btn.href = '/demo/siteA/export.csv?date=' + encodeURIComponent(input.value); }
          input.addEventListener('input', sync);
          input.addEventListener('change', sync);
          sync();
        </script>
      `));
      return true;
    }
    if (p === "/demo/siteA/export.csv") {
      const date = url.searchParams.get("date") || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        sendJson(res, { ok: false, message: "invalid date" }, 400);
        return true;
      }
      res.writeHead(200, {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="export-${date}.csv"`,
      });
      res.end(exportCsv(date));
      return true;
    }
    if (p === "/demo/siteA/reports") {
      sendHtml(res, layout("A 站 · 报表下载", `
        <h1 id="reports-page">报表下载</h1>
        <p class="sub">每 10 小时的任务会下载这个文件到本地，并按保留策略归档（演示用 CSV）。</p>
        <a id="report-link" class="btn" href="/demo/siteA/reports/report.csv" download>下载最新报表</a>
      `));
      return true;
    }
    if (p === "/demo/siteA/reports/report.csv") {
      res.writeHead(200, {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": 'attachment; filename="report.csv"',
      });
      res.end(reportCsv());
      return true;
    }
  }

  // ---------------- B 站 ----------------
  if (site === "siteB") {
    if (p === "/demo/siteB/" || p === "/demo/siteB") {
      const batches = db.listDemoBatches();
      sendHtml(res, layout("B 站 · 导入目标", `
        <h1 id="dashboard">B 站工作台</h1>
        <p class="sub">这里是「数据目标」：定时任务会上传 CSV 并回读导入结果。同一天重复导入会被幂等拦截。</p>
        <p><a class="btn ghost" href="/demo/siteB/import">前往导入页</a></p>
        <h3>已导入批次</h3>
        ${batches.length ? `<ul>${batches.map((b: any) => `<li>${b.date} · ${b.rows} 行 · ${b.filename}</li>`).join("")}</ul>` : "<p class='small'>暂无批次。</p>"}
      `));
      return true;
    }
    if (p === "/demo/siteB/import") {
      sendHtml(res, layout("B 站 · 导入", `
        <h1 id="import-page">导入 CSV</h1>
        <p class="sub">选择 A 站导出的 CSV 后提交。演示站按「日期」幂等：同一天重复导入会返回相同结果。</p>
        <label for="import-file">CSV 文件</label>
        <input id="import-file" type="file" accept=".csv,text/csv" />
        <button id="import-btn" type="button">提交导入</button>
        <div id="import-result" class="result"></div>
        <script>
          const file = document.getElementById('import-file');
          const btn = document.getElementById('import-btn');
          const out = document.getElementById('import-result');
          btn.addEventListener('click', async () => {
            const f = file.files && file.files[0];
            if (!f) { out.textContent = '请选择文件'; return; }
            out.textContent = '导入中…';
            try {
              const content = await f.text();
              const resp = await fetch('/demo/siteB/api/import', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ filename: f.name, content }),
              });
              const j = await resp.json();
              out.textContent = j.message || (j.ok ? '导入成功' : '导入失败');
            } catch (e) {
              out.textContent = '导入失败：' + e.message;
            }
          });
        </script>
      `));
      return true;
    }
    if (p === "/demo/siteB/api/import" && req.method === "POST") {
      const body = await readBody(req);
      let payload: any = {};
      try {
        payload = JSON.parse(body || "{}");
      } catch {
        sendJson(res, { ok: false, message: "无效的 JSON" }, 400);
        return true;
      }
      const lines = String(payload.content || "").split(/\r?\n/).filter((l: string) => l.trim() !== "");
      const dataLines = lines.slice(1);
      const firstDate = (dataLines[0] || "").split(",")[0]?.trim() || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDate) || dataLines.length === 0) {
        sendJson(res, { ok: false, message: "CSV 格式不正确（需要 日期 列）" }, 400);
        return true;
      }
      const existing = db.getDemoBatch(firstDate);
      if (existing) {
        sendJson(res, {
          ok: true,
          rows: existing.rows,
          message: `导入成功 ${existing.rows} 行（幂等：${firstDate} 已存在，未重复写入）`,
        });
        return true;
      }
      db.addDemoBatch(firstDate, dataLines.length, String(payload.filename || "upload.csv"));
      sendJson(res, {
        ok: true,
        rows: dataLines.length,
        message: `导入成功 ${dataLines.length} 行（日期 ${firstDate}）`,
      });
      return true;
    }
    if (p === "/demo/siteB/batches") {
      sendJson(res, { batches: db.listDemoBatches() });
      return true;
    }
  }

  return false;
}

/** 演示站点首页（挂在 /demo） */
export function demoIndexHtml(): string {
  return layout("演示站点", `
    <h1>演示站点</h1>
    <p class="sub">这两个小站点用于在本地验证两条示例任务；真实站点只要改 <code>config/config.json</code> 里的选择器即可，无需改代码。</p>
    <ul>
      <li><a href="/demo/siteA/">A 站（导出源）</a> · 登录 alice / demo-a</li>
      <li><a href="/demo/siteB/">B 站（导入目标）</a> · 登录 bob / demo-b</li>
    </ul>
    <p class="small">提示：演示站点的登录、导出、导入都是真实 HTTP 流程，任务通过 Playwright 操作它们。</p>
  `);
}
