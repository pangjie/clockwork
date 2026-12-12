// 保留策略与清理：本地数据保留约 1 个月；站间传输的临时文件在任务内立即删除
import fs from "node:fs";
import path from "node:path";
import type { AppConfig } from "./types.ts";
import type { Db } from "./db.ts";
import { iso } from "./time.ts";

export function runRetention(db: Db, cfg: AppConfig): { artifacts: number; tmp: number } {
  let artifacts = 0;
  let tmp = 0;
  const now = iso(Date.now());

  for (const art of db.expiredArtifacts(now)) {
    try {
      const resolved = path.resolve(art.path);
      if (resolved.startsWith(path.resolve(cfg.dataDir)) && fs.existsSync(resolved)) {
        fs.rmSync(resolved, { force: true });
      }
      db.markArtifactDeleted(art.id);
      artifacts++;
    } catch (err) {
      console.warn("[retention] 清理产物失败：", (err as Error).message);
    }
  }

  // 临时目录 TTL（崩溃残留的下载目录）
  const tmpRoot = path.join(cfg.dataDir, "tmp");
  const ttlMs = Math.max(1, cfg.runTmpTtlDays) * 86_400_000;
  try {
    for (const entry of fs.readdirSync(tmpRoot)) {
      const dir = path.join(tmpRoot, entry);
      const st = fs.statSync(dir);
      if (st.isDirectory() && Date.now() - st.mtimeMs > ttlMs) {
        fs.rmSync(dir, { recursive: true, force: true });
        tmp++;
      }
    }
  } catch {
    /* ignore */
  }
  return { artifacts, tmp };
}
