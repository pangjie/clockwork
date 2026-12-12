// 控制台：任务开关 / 定时设置 / 运行记录 / 通知 / 导出文件
const $ = (sel) => document.querySelector(sel);
const STATUS = {
  queued: ["排队中", "st-queued"],
  running: ["运行中", "st-running"],
  retrying: ["等待重试", "st-retrying"],
  waiting_for_human: ["待处理", "st-waiting_for_human"],
  succeeded: ["成功", "st-succeeded"],
  failed: ["失败", "st-failed"],
  canceled: ["已取消", "st-canceled"],
};
const state = { status: null, tasks: [], runs: [], notifications: [], editing: null };
let pollTimer = null;
let toastTimer = null;

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function pad(n) {
  return String(n).padStart(2, "0");
}
function statusChip(status) {
  const [label, cls] = STATUS[status] || [status, "st-queued"];
  return `<span class="status ${cls}">${label}</span>`;
}
function duration(ms) {
  if (!ms || ms < 0) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m} 分 ${rest} 秒` : `${m} 分`;
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分`;
}
async function api(path, options = {}) {
  const res = await fetch(path, { headers: { "content-type": "application/json" }, ...options });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
  return data;
}
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2400);
}

async function loadAll() {
  try {
    const [status, tasks, runs, notifications] = await Promise.all([
      api("/api/status"),
      api("/api/tasks"),
      api("/api/runs?limit=30"),
      api("/api/notifications"),
    ]);
    state.status = status;
    state.tasks = tasks.tasks || [];
    state.runs = runs.runs || [];
    state.notifications = notifications.notifications || [];
    render();
  } catch (err) {
    console.warn("刷新失败", err);
  }
}

function render() {
  const st = state.status;
  if (!st) return;
  $("#status-next").textContent = st.next_run ? `下次 ${st.next_run.name} · ${st.next_run.display}` : "没有启用的任务";
  $("#status-active").textContent = `运行中 ${st.active}/${st.concurrency}`;
  $("#unread").textContent = String(st.unread);

  const today = new Date().toDateString();
  const todays = state.runs.filter((r) => new Date(r.created_at).toDateString() === today);
  const ok = todays.filter((r) => r.status === "succeeded").length;
  const bad = todays.filter((r) => r.status === "failed").length;
  $("#today-stats").textContent = `今日 成功 ${ok} · 失败 ${bad}`;

  renderTasks();
  renderRuns();
  renderNotifications();
}

function renderTasks() {
  const box = $("#task-list");
  if (!state.tasks.length) {
    box.innerHTML = '<p class="empty">暂无任务</p>';
    return;
  }
  box.innerHTML = state.tasks
    .map((task) => {
      const last = task.last_run;
      const lastText = last
        ? `上次 ${statusChip(last.status)} ${esc(last.display)}${last.duration_ms ? ` · ${duration(last.duration_ms)}` : ""}`
        : "尚未运行";
      const active = task.active > 0 ? `运行中 ${task.active}` : "";
      return `<article class="task">
        <div class="task-info">
          <div class="task-title">${esc(task.name)}</div>
          <div class="task-rule">${esc(task.rule)}</div>
          <div class="task-meta">
            <span>${task.enabled ? `下次 ${esc(task.next_run_display)}` : "已暂停"}</span>
            <span class="sep">·</span>
            <span>${lastText}</span>
            ${active ? `<span class="sep">·</span><span>${active}</span>` : ""}
          </div>
        </div>
        <div class="task-controls">
          <label class="switch" title="${task.enabled ? "暂停任务" : "启用任务"}">
            <input type="checkbox" data-action="toggle" data-id="${task.id}" ${task.enabled ? "checked" : ""} />
            <span></span>
          </label>
          <button class="btn primary" data-action="run" data-id="${task.id}">立即运行</button>
          <button class="btn" data-action="edit" data-id="${task.id}">修改配置</button>
        </div>
      </article>`;
    })
    .join("");
}

function renderRuns() {
  const body = $("#runs-table tbody");
  if (!state.runs.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty">暂无运行记录</td></tr>';
    return;
  }
  body.innerHTML = state.runs
    .map(
      (r) => `<tr>
        <td class="mono">${esc(r.created_display)}</td>
        <td>${esc(r.workflow_name)}</td>
        <td>${statusChip(r.status)}</td>
        <td>${r.attempt_count}/${r.max_attempts}</td>
        <td>${r.duration_ms ? duration(r.duration_ms) : "—"}</td>
        <td><button class="btn" data-action="detail" data-id="${r.id}">详情</button></td>
      </tr>`,
    )
    .join("");
}

function renderNotifications() {
  const box = $("#notifications");
  if (!state.notifications.length) {
    box.innerHTML = '<p class="empty">暂无通知</p>';
    return;
  }
  box.innerHTML = state.notifications
    .map(
      (n) => `<div class="notice level-${esc(n.level)} ${n.read ? "" : "unread"} ${n.run_id ? "clickable" : ""}"
          ${n.run_id ? `data-action="detail" data-id="${n.run_id}" data-note="${n.id}"` : ""}>
        <span class="dot"></span>
        <div class="notice-main">
          <div class="notice-title">${esc(n.title)}</div>
          <div class="notice-body">${esc(n.body)}</div>
          <div class="notice-time">${esc(n.display)}</div>
        </div>
      </div>`,
    )
    .join("");
}

/* ---------------- 定时设置 ---------------- */
function parseCron(expression) {
  const parts = String(expression || "0 8 * * *").trim().split(/\s+/);
  const [min, hour, dom, , dow] = parts;
  const time = `${pad(Number(hour) || 8)}:${pad(Number(min) || 0)}`;
  if (dow !== "*" && /^\d$/.test(dow)) return { mode: "weekly", time, weekday: String(Number(dow)) };
  if (dom !== "*" && /^\d+$/.test(dom)) return { mode: "monthly", time, day: String(Number(dom)) };
  return { mode: "daily", time };
}

function openScheduleModal(task) {
  state.editing = task;
  $("#schedule-title").textContent = task.name;
  $("#edit-enabled").checked = task.enabled;
  $("#edit-timezone").value = task.timezone;
  $("#edit-max-attempts").value = String(task.max_attempts ?? 2);
  const modes = ["daily", "weekly", "monthly", "interval"];
  let info;
  if (task.kind === "interval") {
    const m = /^(\d+(?:\.\d+)?)\s*(m|h|d)$/.exec(task.every || "6h");
    info = { mode: "interval", n: Number(m?.[1] || 6), unit: m?.[2] || "h" };
  } else {
    info = parseCron(task.expression);
  }
  const [hour, minute] = (info.time || "08:00").split(":").map(Number);
  $("#edit-hour").value = String(hour || 0);
  $("#edit-minute").value = String(minute || 0);
  $("#edit-weekday").value = info.weekday || "1";
  const daySelect = $("#edit-day");
  if (!daySelect.options.length) {
    daySelect.innerHTML = Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${i + 1} 日</option>`).join("");
  }
  daySelect.value = info.day || "1";
  $("#edit-every-n").value = info.n || 6;
  $("#edit-every-unit").value = info.unit || "h";
  for (const btn of document.querySelectorAll("#edit-mode button")) {
    btn.classList.toggle("active", btn.dataset.mode === info.mode);
  }
  updateFormRows();
  $("#schedule-modal").hidden = false;
}

function currentMode() {
  return document.querySelector("#edit-mode button.active")?.dataset.mode || "daily";
}

function updateFormRows() {
  const mode = currentMode();
  $("#row-time").hidden = mode === "interval";
  $("#row-weekday").hidden = mode !== "weekly";
  $("#row-day").hidden = mode !== "monthly";
  $("#row-interval").hidden = mode !== "interval";
  updatePreview();
}

function updatePreview() {
  const mode = currentMode();
  let text = "";
  if (mode === "interval") {
    const n = Number($("#edit-every-n").value) || 1;
    const unit = { m: "分钟", h: "小时", d: "天" }[$("#edit-every-unit").value];
    text = `每 ${n} ${unit}`;
  } else {
    const time = `${pad(Number($("#edit-hour").value))}:${pad(Number($("#edit-minute").value))}`;
    if (mode === "daily") text = `每天 ${time}`;
    else if (mode === "weekly") text = `每周${["周日", "周一", "周二", "周三", "周四", "周五", "周六"][Number($("#edit-weekday").value)]} ${time}`;
    else text = `每月 ${Number($("#edit-day").value)} 日 ${time}`;
  }
  $("#edit-preview").textContent = `${text} · ${$("#edit-timezone").value}`;
}

function cronFromForm() {
  const hour = Number($("#edit-hour").value);
  const minute = Number($("#edit-minute").value);
  const mode = currentMode();
  if (mode === "weekly") return `${minute} ${hour} * * ${Number($("#edit-weekday").value)}`;
  if (mode === "monthly") return `${minute} ${hour} ${Number($("#edit-day").value)} * *`;
  return `${minute} ${hour} * * *`;
}

async function saveSchedule() {
  const task = state.editing;
  if (!task) return;
  const mode = currentMode();
  const body = {
    enabled: $("#edit-enabled").checked,
    timezone: $("#edit-timezone").value,
    maxAttempts: Math.max(1, Math.min(10, Math.floor(Number($("#edit-max-attempts").value) || 2))),
  };
  if (mode === "interval") {
    const n = Math.max(1, Math.floor(Number($("#edit-every-n").value) || 1));
    body.kind = "interval";
    body.every = `${n}${$("#edit-every-unit").value}`;
  } else {
    body.kind = "cron";
    body.expression = cronFromForm();
  }
  try {
    await api(`/api/schedules/${task.id}`, { method: "PUT", body: JSON.stringify(body) });
    $("#schedule-modal").hidden = true;
    toast("定时设置已保存");
    await loadAll();
  } catch (err) {
    toast(err.message);
  }
}

/* ---------------- 运行详情 ---------------- */
async function openRunModal(runId, noteId) {
  try {
    const detail = await api(`/api/runs/${runId}`);
    const run = detail.run;
    $("#run-title").textContent = run.workflow_name || "运行详情";
    $("#run-meta").innerHTML = [
      statusChip(run.status),
      `<span>开始 ${esc(run.created_display)}</span>`,
      `<span>次数 ${run.attempt_count}/${run.max_attempts}</span>`,
      run.started_at && run.finished_at ? `<span>耗时 ${duration(Date.parse(run.finished_at) - Date.parse(run.started_at))}</span>` : "",
      run.error_message ? `<span>错误：${esc(run.error_message)}</span>` : "",
    ]
      .filter(Boolean)
      .join('<span class="dot-sep"></span>');

    const actions = [];
    if (["queued", "running", "retrying"].includes(run.status)) {
      actions.push(`<button class="btn" data-action="cancel" data-id="${run.id}">取消运行</button>`);
    }
    if (run.status === "waiting_for_human") {
      actions.push(`<button class="btn primary" data-action="resume" data-id="${run.id}">已处理，恢复运行</button>`);
    }
    if (["failed", "canceled"].includes(run.status)) {
      actions.push(`<button class="btn primary" data-action="retry" data-id="${run.id}">再运行一次</button>`);
    }
    $("#run-actions").innerHTML = actions.join("");

    $("#run-events").innerHTML = (detail.events || [])
      .map(
        (e) => `<li>
          <span class="t-time">${esc(e.display)}</span>
          <span class="t-text">${esc(e.message)}<span class="t-type">${esc(e.type)}</span></span>
        </li>`,
      )
      .join("");

    $("#run-files").innerHTML = (detail.artifacts || []).length
      ? detail.artifacts
          .map(
            (a) => `<div class="file">
              <div>
                <div class="file-name">${esc(a.name)}</div>
                <div class="file-meta">${esc(a.size_display)}</div>
              </div>
              <a href="/api/artifacts/${a.id}/download">下载</a>
            </div>`,
          )
          .join("")
      : '<p class="empty">本次运行没有可下载文件</p>';

    $("#run-modal").hidden = false;
    if (noteId) {
      api(`/api/notifications/${noteId}/read`, { method: "POST" }).then(loadAll);
    }
  } catch (err) {
    toast(err.message);
  }
}

/* ---------------- 交互 ---------------- */
async function act(action, el) {
  const task = state.tasks.find((t) => t.id === el.dataset.id);
  try {
    if (action === "run" && task) {
      await api(`/api/schedules/${task.id}/run-now`, { method: "POST" });
      toast("已加入队列");
    } else if (action === "edit" && task) {
      openScheduleModal(task);
      return;
    } else if (action === "detail") {
      await openRunModal(el.dataset.id, el.dataset.note);
      return;
    } else if (action === "cancel") {
      await api(`/api/runs/${el.dataset.id}/cancel`, { method: "POST" });
      toast("已请求取消");
      $("#run-modal").hidden = true;
    } else if (action === "retry") {
      const res = await api(`/api/runs/${el.dataset.id}/retry`, { method: "POST" });
      toast("已重新运行");
      $("#run-modal").hidden = true;
      await openRunModal(res.run_id);
      return;
    } else if (action === "resume") {
      await api(`/api/runs/${el.dataset.id}/resume`, { method: "POST" });
      toast("已恢复运行");
      $("#run-modal").hidden = true;
    } else if (action === "read-all") {
      await api("/api/notifications/read-all", { method: "POST" });
    }
    await loadAll();
  } catch (err) {
    toast(err.message);
  }
}

document.addEventListener("click", (ev) => {
  const close = ev.target.closest("[data-close]");
  if (close) {
    if (close.dataset.close === "schedule") $("#schedule-modal").hidden = true;
    if (close.dataset.close === "run") $("#run-modal").hidden = true;
    return;
  }
  if (ev.target.closest("#read-all")) {
    void act("read-all", ev.target);
    return;
  }
  const modeBtn = ev.target.closest("#edit-mode button");
  if (modeBtn) {
    for (const btn of document.querySelectorAll("#edit-mode button")) btn.classList.toggle("active", btn === modeBtn);
    updateFormRows();
    return;
  }
  const el = ev.target.closest("[data-action]");
  if (!el || el.tagName === "INPUT") return;
  ev.preventDefault();
  void act(el.dataset.action, el);
});

$("#task-list").addEventListener("change", async (ev) => {
  const input = ev.target.closest('input[data-action="toggle"]');
  if (!input) return;
  const id = input.dataset.id;
  try {
    await api(`/api/schedules/${id}`, { method: "PUT", body: JSON.stringify({ enabled: input.checked }) });
    toast(input.checked ? "任务已启用" : "任务已暂停");
    await loadAll();
  } catch (err) {
    input.checked = !input.checked;
    toast(err.message);
  }
});

$("#edit-mode").addEventListener("click", () => {});
for (const id of ["#edit-hour", "#edit-minute", "#edit-weekday", "#edit-day", "#edit-every-n", "#edit-every-unit", "#edit-timezone"]) {
  $(id).addEventListener("change", updatePreview);
  $(id).addEventListener("input", updatePreview);
}
$("#save-schedule").addEventListener("click", () => void saveSchedule());
$("#notify-jump").addEventListener("click", () => $("#notifications").scrollIntoView({ behavior: "smooth", block: "center" }));
window.addEventListener("keydown", (ev) => {
  if (ev.key !== "Escape") return;
  $("#schedule-modal").hidden = true;
  $("#run-modal").hidden = true;
});

function fillTimeOptions() {
  $("#edit-hour").innerHTML = Array.from({ length: 24 }, (_, i) => `<option value="${i}">${pad(i)}</option>`).join("");
  $("#edit-minute").innerHTML = Array.from({ length: 60 }, (_, i) => `<option value="${i}">${pad(i)}</option>`).join("");
}

async function boot() {
  fillTimeOptions();
  await loadAll();
  pollTimer = setInterval(() => {
    if (!document.hidden && $("#schedule-modal").hidden) void loadAll();
  }, 4000);
}
void boot();
