// 端到端：启动真实服务 + 真实 Chrome，跑通两条示例任务（含幂等与清理）
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../src/config.ts";
import { createHeartbeat } from "../src/app.ts";
import { previousDate, localDate } from "../src/time.ts";

async function waitFor(fn: () => boolean, timeoutMs = 90_000, step = 300): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, step));
  }
  throw new Error(`等待超时（${timeoutMs}ms）`);
}

test("端到端：每日导出导入 + 每10小时下载（步骤任务）", { timeout: 180_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-e2e-"));
  const secretsFile = path.join(dir, "secrets.json");
  fs.writeFileSync(
    secretsFile,
    JSON.stringify({
      siteA: { username: "alice", password: "demo-a" },
      siteB: { username: "bob", password: "demo-b" },
    }),
  );
  const login = (file: string) => ({
    path: "/login",
    usernameSelector: "#username",
    passwordSelector: "#password",
    submitSelector: "#login-btn",
    successSelector: "#dashboard",
    sessionFile: file,
  });
  const sites = {
    siteA: {
      name: "演示站 A",
      baseUrl: "http://127.0.0.1:0/demo/siteA",
      credentialsKey: "siteA",
      login: login("siteA.session.json"),
    },
    siteB: {
      name: "演示站 B",
      baseUrl: "http://127.0.0.1:0/demo/siteB",
      credentialsKey: "siteB",
      login: login("siteB.session.json"),
    },
  };
  const cfg = {
    ...loadConfig(),
    dataDir: dir,
    port: 0,
    host: "127.0.0.1",
    tickMs: 200,
    sites,
    secretsFile,
    seedFile: path.resolve(import.meta.dirname, "fixtures/seed.demo.json"),
  };
  const app = await createHeartbeat(cfg);
  const port = await app.start();
  // 端口是动态分配的：把演示站点地址改成实际端口
  for (const site of Object.values(app.cfg.sites)) {
    site.baseUrl = `http://127.0.0.1:${port}/demo/${site.credentialsKey}`;
  }
  try {
    const schedules = app.db.listSchedulesWithWorkflow();
    const daily = schedules.find((s: any) => s.workflow_key === "daily-export-import");
    const tenh = schedules.find((s: any) => s.workflow_key === "every-10h-download");

    // 场景一：每日导出 → 导入
    const runDaily = app.scheduler.runNow(daily.id);
    // 场景二：每 10 小时下载 → 本地归档
    const runDownload = app.scheduler.runNow(tenh.id);

    await waitFor(() => {
      const a = app.db.getRun(runDaily.id)!;
      const b = app.db.getRun(runDownload.id)!;
      return a.status === "succeeded" && b.status === "succeeded";
    });

    // ① B 站收到 5 行，业务日期 = 手动运行时间的前一天
    const batches = app.db.listDemoBatches();
    assert.equal(batches.length, 1);
    assert.equal(batches[0].rows, 5);
    const expectedDate = previousDate(localDate(Date.now(), app.cfg.timezone));
    assert.equal(batches[0].date, expectedDate);

    // ② 外部操作账本已确认
    const op = app.db.getExternalOp(
      (await import("../src/external-ops.ts")).externalOpKey("daily-export-import", "siteB.import", expectedDate),
    );
    assert.equal(op.state, "confirmed");

    // ③ 下载任务有保留产物，且保留期约 30 天
    const artifacts = app.db.listArtifacts(20);
    assert.ok(artifacts.length >= 1, "应至少有一个下载产物");
    const art = artifacts[0];
    assert.ok(fs.existsSync(art.path));
    const days = (Date.parse(art.retention_until) - Date.now()) / 86_400_000;
    assert.ok(days > 28 && days < 31, `保留期异常：${days} 天`);

    // ④ 站间传输的临时文件已删除（tmp 目录为空）
    const tmpEntries = fs.readdirSync(path.join(app.cfg.dataDir, "tmp"));
    assert.deepEqual(tmpEntries, [], "传输临时目录应为空");

    // ⑤ 通知以页面内提示形式存在，且不重复
    assert.ok(app.db.listNotifications(20).filter((n) => n.level === "info").length >= 2);

    // ⑥ 重复运行每日任务：op_key 命中 → 跳过剩余步骤，不会重复导入
    const rerun = app.scheduler.runNow(daily.id);
    await waitFor(() => app.db.getRun(rerun.id)!.status === "succeeded");
    assert.equal(app.db.listDemoBatches().length, 1, "不应产生第二个批次");
    const events = app.db.listEvents(rerun.id);
    assert.ok(events.some((e) => e.message.includes("跳过剩余步骤")), "重复运行应命中幂等并跳过");

    // ⑦ 调度器会自动触发（把 interval 日程拨到 2 秒后）
    const target = new Date(Date.now() + 2000).toISOString();
    app.db.db.prepare("UPDATE schedules SET next_run_at=?, jitter_s=0 WHERE id=?").run(target, tenh.id);
    const before = Number((app.db.db.prepare("SELECT COUNT(*) AS n FROM runs").get() as any).n);
    await waitFor(() => Number((app.db.db.prepare("SELECT COUNT(*) AS n FROM runs").get() as any).n) > before, 20_000);
    const auto = app.db.listRuns(5)[0];
    assert.equal(auto.trigger, "schedule");
    await waitFor(() => app.db.getRun(auto.id)!.status === "succeeded");

    // ⑧ API 可用（控制台数据源）
    const statusRes = await fetch(`http://127.0.0.1:${port}/api/status`, { headers: { connection: "close" } });
    assert.equal(statusRes.status, 200);
    const status = await statusRes.json();
    assert.ok(status.stats.workflows >= 2);
    assert.equal(status.timezone, app.cfg.timezone);

    // ⑨ 修改配置：最大尝试次数可配置（1–10，默认 2）
    const tasksRes = await fetch(`http://127.0.0.1:${port}/api/tasks`, { headers: { connection: "close" } });
    const taskList = (await tasksRes.json()).tasks;
    const taskTarget = taskList.find((t: any) => t.task_key === "daily-export-import") || taskList[0];
    assert.equal(taskTarget.max_attempts, 2);
    const putRes = await fetch(`http://127.0.0.1:${port}/api/schedules/${taskTarget.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify({ maxAttempts: 3 }),
    });
    assert.equal(putRes.status, 200);
    assert.equal((await putRes.json()).task.max_attempts, 3);
    const badRes = await fetch(`http://127.0.0.1:${port}/api/schedules/${taskTarget.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify({ maxAttempts: 0 }),
    });
    assert.equal(badRes.status, 400);
    const restoreRes = await fetch(`http://127.0.0.1:${port}/api/schedules/${taskTarget.id}`, {
      method: "PUT",
      headers: { "content-type": "application/json", connection: "close" },
      body: JSON.stringify({ maxAttempts: 2 }),
    });
    assert.equal((await restoreRes.json()).task.max_attempts, 2);
  } finally {
    await app.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
