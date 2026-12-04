import { readStateRows } from "./state.ts";
import type { TursoClient } from "./turso.ts";
import { jsonResponse } from "./http.ts";
interface ReceiptMedia {
  id: string;
  name: string;
  mimeType: string;
  base64: string | null;
  driveUrl: string;
  createdAt: string;
}
const formats = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
function valid(value: unknown): value is ReceiptMedia {
  if (!value || typeof value !== "object") return false;
  const r = value as ReceiptMedia;
  return (
    typeof r.id === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(r.id) &&
    typeof r.name === "string" &&
    r.name.length <= 500 &&
    formats.includes(r.mimeType) &&
    typeof r.createdAt === "string" &&
    Number.isFinite(Date.parse(r.createdAt)) &&
    (r.base64 === null ||
      (typeof r.base64 === "string" &&
        r.base64.length <= 13981016 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(r.base64))) &&
    typeof r.driveUrl === "string" &&
    (!r.driveUrl ||
      /^https:\/\/drive.google.com\/file\/d\/[A-Za-z0-9_-]+\/(?:view|preview)$/.test(
        r.driveUrl,
      )) &&
    !!(r.base64 || r.driveUrl)
  );
}
export async function exportFinanceMedia(
  db: TursoClient,
  origin: string | null,
) {
  const rows = await db.execute(
    "SELECT id,name,mime_type,base64,drive_url,created_at FROM media_staging WHERE kind='receipt'",
  );
  return jsonResponse(
    {
      success: true,
      financeMedia: rows.rows.map((r) => ({
        id: r.id,
        name: r.name,
        mimeType: r.mime_type,
        base64: r.base64 ?? null,
        driveUrl: r.drive_url ?? "",
        createdAt: r.created_at,
      })),
    },
    origin,
  );
}
export async function restoreFinanceMedia(
  payload: Record<string, unknown>,
  db: TursoClient,
  origin: string | null,
) {
  const rows = payload.financeMedia;
  if (
    !Array.isArray(rows) ||
    rows.length > 1000 ||
    !rows.every(valid) ||
    new Set(rows.map((r) => r.id)).size !== rows.length
  )
    return jsonResponse(
      {
        success: false,
        error:
          "Invalid receipt media backup. No receipt mappings were restored.",
      },
      origin,
      400,
    );
  const saved = (await readStateRows(db)).get("workspace");
  const reset = saved ? JSON.parse(saved.value).financeReset : undefined;
  if (reset && rows.some((r) => r.createdAt < reset.at))
    return jsonResponse(
      {
        success: false,
        error: "Receipts from before the finance reset cannot be restored.",
      },
      origin,
      409,
    );
  if (rows.length)
    await db.transaction(
      rows.map((r) => ({
        sql: "INSERT INTO media_staging(id,kind,name,mime_type,base64,drive_url,status,created_at) VALUES (?,'receipt',?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
        args: [
          r.id,
          r.name,
          r.mimeType,
          r.base64,
          r.driveUrl,
          r.base64 ? "pending" : "offloaded",
          r.createdAt,
        ],
      })),
    );
  return jsonResponse(
    {
      success: true,
      restored: rows.length,
      note: "Existing receipt IDs were preserved.",
    },
    origin,
  );
}
