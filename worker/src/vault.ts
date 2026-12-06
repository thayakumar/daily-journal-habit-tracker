import { isEnvelope } from "../../src/vault/crypto.ts";
import { jsonResponse, type WorkerEnv } from "./http.ts";
import { sha256Hex } from "./state.ts";
import { TursoClient } from "./turso.ts";

export async function handleVaultRequest(
  request: Request,
  env: WorkerEnv,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const origin = request.headers.get("Origin");
  if (request.method !== "GET" && request.method !== "POST")
    return jsonResponse({ error: "Method not allowed" }, origin, 405);
  const db = new TursoClient(
    env.TURSO_DATABASE_URL,
    env.TURSO_AUTH_TOKEN,
    fetchImpl,
  );
  await db.execute(
    "CREATE TABLE IF NOT EXISTS kv_state (key TEXT PRIMARY KEY,value TEXT NOT NULL,revision TEXT NOT NULL,updated_at INTEGER NOT NULL)",
  );
  const result = await db.execute(
    "SELECT key,value,revision FROM kv_state WHERE key IN ('login-vault','login-vault-reset')",
  );
  const row = result.rows.find(r=>r.key==="login-vault");
  const reset=result.rows.find(r=>r.key==="login-vault-reset");
  const resetId=reset?JSON.parse(String(reset.value)).id as string:undefined;
  const stored = row ? JSON.parse(String(row.value)) : null;
  const revision = row ? String(row.revision) : "";
  if (request.method === "GET")
    return jsonResponse(
      {
        success: true,
        initialized: !!stored,
        revision,
        resetId,
        ...(stored
          ? { salt: stored.envelope.salt, rounds: stored.envelope.rounds }
          : {}),
      },
      origin,
    );
  let input: Record<string, unknown>;
  try {
    input = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Invalid request" }, origin, 400);
  }
  if (
    !input ||
    typeof input !== "object" ||
    typeof input.token !== "string" ||
    !/^[A-Za-z0-9+/]{43}=$/.test(input.token)
  )
    return jsonResponse({ error: "Unlock the vault first." }, origin, 401);
  const verifier = await sha256Hex(input.token);
  if(resetId && input.resetId!==resetId)
    return jsonResponse({error:"The old vault was deleted. Refresh to start your new login list.",code:"VAULT_RESET"},origin,409);
  if (stored) {
    let different = 0;
    for (let i = 0; i < verifier.length; i++)
      different |=
        verifier.charCodeAt(i) ^ String(stored.verifier).charCodeAt(i);
    if (different)
      return jsonResponse(
        { error: "Vault credentials do not match." },
        origin,
        401,
      );
  }
  if (input.action === "read")
    return stored
      ? jsonResponse(
          { success: true, envelope: stored.envelope, revision, resetId },
          origin,
        )
      : jsonResponse({ error: "Vault has not been created." }, origin, 404);
  if (
    input.action !== "save" ||
    !isEnvelope(input.envelope) ||
    typeof input.expectedRevision !== "string"
  )
    return jsonResponse({ error: "Invalid encrypted vault." }, origin, 400);
  if (input.expectedRevision !== revision)
    return jsonResponse(
      {
        code: "CONFLICT",
        error:
          "Another device changed the vault. Export your encrypted copy, then load the cloud version before editing.",
      },
      origin,
      409,
    );
  if (stored && stored.envelope.salt !== input.envelope.salt)
    return jsonResponse(
      { error: "Vault salt cannot change during a normal save." },
      origin,
      400,
    );
  const serialized = JSON.stringify({ envelope: input.envelope, verifier });
  const nextRevision = await sha256Hex(serialized);
  const saved = stored
    ? await db.execute(
        "UPDATE kv_state SET value = ?, revision = ?, updated_at = ? WHERE key = ? AND revision = ?",
        [serialized, nextRevision, Date.now(), "login-vault", revision],
      )
    : await db.execute(
        "INSERT INTO kv_state (key, value, revision, updated_at) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM kv_state WHERE key = ?)",
        ["login-vault", serialized, nextRevision, Date.now(), "login-vault"],
      );
  if (saved.affectedRowCount !== 1)
    return jsonResponse(
      {
        code: "CONFLICT",
        error:
          "Another device saved first. Reload the vault before changing it.",
      },
      origin,
      409,
    );
  return jsonResponse({ success: true, revision: nextRevision }, origin);
}
