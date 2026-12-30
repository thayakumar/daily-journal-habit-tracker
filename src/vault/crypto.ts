export const VAULT_ROUNDS = 310000;
export interface VaultEntry {
  id: string;
  title: string;
  username: string;
  password: string;
  website: string;
  notes: string;
  updatedAt: string;
}
export interface VaultEnvelope {
  version: 1;
  salt: string;
  rounds: number;
  iv: string;
  ciphertext: string;
}
export interface VaultKeys {
  resetId?: string;
  key: CryptoKey;
  token: string;
  salt: string;
}
export function isVaultEntries(value: unknown): value is VaultEntry[] {
  return (
    Array.isArray(value) &&
    new Set(value.map((v) => v?.id)).size === value.length &&
    value.every(
      (v) =>
        v &&
        [
          "id",
          "title",
          "username",
          "password",
          "website",
          "notes",
          "updatedAt",
        ].every((k) => typeof v[k] === "string"),
    )
  );
}
export function toBase64(bytes: Uint8Array): string {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw);
}
export function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
export function isEnvelope(value: unknown): value is VaultEnvelope {
  if (!value || typeof value !== "object") return false;
  if (
    Object.keys(value).some(
      (key) => !["version", "salt", "rounds", "iv", "ciphertext"].includes(key),
    )
  )
    return false;
  const v = value as VaultEnvelope;
  try {
    return (
      v.version === 1 &&
      v.rounds === VAULT_ROUNDS &&
      fromBase64(v.salt).length === 16 &&
      fromBase64(v.iv).length === 12 &&
      fromBase64(v.ciphertext).length >= 16 &&
      v.ciphertext.length <= 2_000_000
    );
  } catch {
    return false;
  }
}
export async function deriveVaultKeys(
  password: string,
  salt = toBase64(crypto.getRandomValues(new Uint8Array(16))),
): Promise<VaultKeys> {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: fromBase64(salt),
        iterations: VAULT_ROUNDS,
      },
      material,
      512,
    ),
  );
  const key = await crypto.subtle.importKey(
    "raw",
    bits.slice(0, 32),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const token = toBase64(bits.slice(32));
  bits.fill(0);
  return { key, token, salt };
}
export async function encryptVault(
  entries: VaultEntry[],
  keys: VaultKeys,
): Promise<VaultEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: new TextEncoder().encode("my-space-login-vault:v1"),
    },
    keys.key,
    new TextEncoder().encode(JSON.stringify(entries)),
  );
  return {
    version: 1,
    rounds: VAULT_ROUNDS,
    salt: keys.salt,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}
export async function decryptVault(
  envelope: VaultEnvelope,
  keys: VaultKeys,
): Promise<VaultEntry[]> {
  const bytes = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64(envelope.iv),
      additionalData: new TextEncoder().encode("my-space-login-vault:v1"),
    },
    keys.key,
    fromBase64(envelope.ciphertext),
  );
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!isVaultEntries(value)) throw Error("Invalid vault contents.");
  return value;
}
