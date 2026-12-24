import type { APIRequestContext } from "@playwright/test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// 既定は docker-compose の backend。別のポートで動かすとき（手元の確認）は環境変数 BACKEND_URL で変える
export const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:8000";
// docker-compose.yml / backend/app/config.py 双方のデフォルト値（.envで上書きしない限り一致する）
const INGEST_API_KEY = process.env.INGEST_API_KEY ?? "change-this-in-production";

// 実機やWizardのcurlコマンドの代わりに、テストからセンサー値を送信する。
export async function sendReading(request: APIRequestContext, ingestKey: string, value: number) {
  const response = await request.post(`${BACKEND_URL}/api/ingest/readings`, {
    headers: { "X-API-Key": INGEST_API_KEY },
    data: { ingestKey, value },
  });
  if (!response.ok()) {
    throw new Error(`ingest failed: ${response.status()} ${await response.text()}`);
  }
}

/**
 * backend の alembic の最新の版（head）の ID。移行ファイルの先頭の「スキーマ版」に使う。
 * backend/alembic/versions/*.py の revision のうち、ほかの down_revision に使われていないものが head。
 * 版を足すたびにテストの直書きを直さなくて済むよう、ファイルから読む（head が 1 つでなければエラー）。
 */
export function currentAlembicHead(): string {
  const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "backend", "alembic", "versions");
  const revisions: string[] = [];
  const downs = new Set<string>();
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".py"))) {
    const text = readFileSync(join(dir, file), "utf8");
    const revision = text.match(/^revision(?::\s*str)?\s*=\s*['"]([^'"]+)['"]/m)?.[1];
    if (revision) revisions.push(revision);
    // down_revision は、文字（直前の版）か None。タプル（合流）のときは、中の文字をすべて拾う
    const down = text.match(/^down_revision[^=]*=\s*(.+)$/m)?.[1] ?? "";
    for (const id of down.matchAll(/['"]([^'"]+)['"]/g)) downs.add(id[1]);
  }
  const heads = revisions.filter((revision) => !downs.has(revision));
  if (heads.length !== 1) throw new Error(`alembic の head が 1 つではありません: ${heads.join(", ")}`);
  return heads[0];
}

/**
 * 移行ファイル（書き出し形式）の版。backend/app/migrate_saas_to_oss.py の `VERSION = <数>` を読む。
 * 取り込み側は、版が違うファイルを拒否する。形式を変えて版を上げるたびに、テストの直書きを直さなくて済む。
 */
export function exportFormatVersion(): number {
  const path = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "backend", "app", "migrate_saas_to_oss.py");
  const version = readFileSync(path, "utf8").match(/^VERSION\s*=\s*(\d+)/m)?.[1];
  if (version === undefined) throw new Error("migrate_saas_to_oss.py に VERSION が見つかりません");
  return Number(version);
}

/** 取り込みの「内容を確認」に使う、センサー 1 件の書き出しファイル（gzip の JSON Lines） */
export function sampleExportFile() {
  const workspaceId = "00000000-0000-4000-8000-000000000001";
  const now = new Date().toISOString();
  const lines = [
    {
      format: "factoreye-workspace-export",
      // 書き出し形式の版（backend の VERSION。取り込み側は、版が違うファイルを拒否する）
      version: exportFormatVersion(),
      workspace_id: workspaceId,
      exported_at: now,
      // 取り込み先と同じスキーマ版でないと取り込めない（backend の移行を足すたびに変わるので、ファイルから読む）
      alembic_version: currentAlembicHead(),
    },
    {
      t: "sensors",
      r: {
        id: "00000000-0000-4000-8000-000000000002",
        workspace_id: workspaceId,
        name: "移行テスト用センサー",
        ingest_key: `e2e-migrate-${Date.now()}`,
        unit: "℃",
        threshold_min_warning: null,
        threshold_min_critical: null,
        threshold_max_warning: null,
        threshold_max_critical: null,
        threshold_dead_band: 0,
        enabled: true,
        created_at: now,
        updated_at: now,
      },
    },
  ];
  const buffer = gzipSync(lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  return { name: "workspace.jsonl.gz", mimeType: "application/gzip", buffer };
}
