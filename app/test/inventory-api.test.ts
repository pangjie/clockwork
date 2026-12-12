// 内库上传 API 客户端测试：用本地 mock 服务验证 GET/POST、鉴权与回执解析
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  InventoryUploadError,
  getCurrentInventory,
  uploadInventoryFile,
} from "../src/inventory-api.ts";

interface MockState {
  revision: number;
  rows: number;
  uploadBody: string;
  uploadContentType: string;
  uploadAuth: string;
}

function startMock(): Promise<{ url: string; state: MockState; close: () => Promise<void> }> {
  const state: MockState = {
    revision: 7,
    rows: 3,
    uploadBody: "",
    uploadContentType: "",
    uploadAuth: "",
  };
  const server = http.createServer((req, res) => {
    if (req.method === "GET") {
      if (req.headers.authorization === "Bearer bad-token") {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "未授权" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          warehouse: "NJ",
          revision: state.revision,
          rows: state.rows,
          skuCount: 2,
          locationCount: 2,
          totalStock: 100,
          importedAt: "2026-12-11T00:00:00.000Z",
          importedBy: "inventory-api",
        }),
      );
      return;
    }
    if (req.method === "POST") {
      state.uploadAuth = String(req.headers.authorization || "");
      state.uploadContentType = String(req.headers["content-type"] || "");
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        state.uploadBody = body;
        state.revision += 1;
        state.rows = 3;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            warehouse: "NJ",
            revision: state.revision,
            rows: 3,
            skuCount: 2,
            locationCount: 2,
            totalStock: 100,
            importedAt: new Date().toISOString(),
          }),
        );
      });
      return;
    }
    res.writeHead(405);
    res.end();
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = (server.address() as any).port;
      resolve({
        url: `http://127.0.0.1:${port}/api/v1/imports/current-inventory`,
        state,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          }),
      });
    });
  });
}

test("内库上传：GET 版本 → POST multipart → 回执解析", async () => {
  const mock = await startMock();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-inv-"));
  const file = path.join(dir, "库存文件_20261211_TEST.xlsx");
  fs.writeFileSync(file, "fake-xlsx-content");
  const opts = { url: mock.url, token: "test-token" };
  try {
    const summary = await getCurrentInventory(opts);
    assert.equal(summary.warehouse, "NJ");
    assert.equal(summary.revision, 7);

    const receipt = await uploadInventoryFile(file, opts, summary.revision);
    assert.equal(receipt.ok, true);
    assert.equal(receipt.revision, 8);
    assert.equal(receipt.rows, 3);
    assert.equal(mock.state.uploadAuth, "Bearer test-token");
    assert.match(mock.state.uploadContentType, /multipart\/form-data/);
    assert.match(mock.state.uploadBody, /name="revision"/);
    assert.match(mock.state.uploadBody, /name="file"/);
    assert.match(mock.state.uploadBody, /inventory-.*TEST\.xlsx|库存文件/);
  } finally {
    await mock.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("内库上传：401 转为 InventoryUploadError", async () => {
  const mock = await startMock();
  try {
    await assert.rejects(
      () => getCurrentInventory({ url: mock.url, token: "bad-token" }),
      (err: unknown) => err instanceof InventoryUploadError && err.status === 401,
    );
  } finally {
    await mock.close();
  }
});
