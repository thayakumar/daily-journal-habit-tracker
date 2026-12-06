import { getApiUrl } from "../lib/sheets-api";
import { isEnvelope, type VaultEnvelope } from "./crypto";
export interface VaultInfo {
  resetId?: string;
  initialized: boolean;
  revision: string;
  salt?: string;
  rounds?: number;
}
function url() {
  return new URL("/vault", getApiUrl()).href;
}
async function checked(response: Response) {
  const data = await response.json();
  if (!response.ok || data.success !== true)
    throw Error(data.error || "Could not sync the encrypted vault.");
  return data;
}
export async function vaultInfo(): Promise<VaultInfo> {
  return checked(await fetch(url(), { cache: "no-store" }));
}
export async function readRemoteVault(
  token: string,
  resetId?: string,
): Promise<{ envelope: VaultEnvelope; revision: string }> {
  const data = await checked(
    await fetch(url(), {
      method: "POST",
      body: JSON.stringify({ action: "read", token, resetId }),
    }),
  );
  if (!isEnvelope(data.envelope))
    throw Error("Invalid encrypted vault response.");
  return data;
}
export async function saveRemoteVault(
  envelope: VaultEnvelope,
  token: string,
  expectedRevision: string,
  resetId?: string,
): Promise<string> {
  const data = await checked(
    await fetch(url(), {
      method: "POST",
      body: JSON.stringify({
        action: "save",
        envelope,
        token,
        expectedRevision,
        resetId,
      }),
    }),
  );
  if (typeof data.revision !== "string" || !data.revision)
    throw Error("Vault save was not confirmed.");
  return data.revision;
}
