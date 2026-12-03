import { useCallback, useEffect, useRef, useState } from "react";
import {
  decryptVault,
  deriveVaultKeys,
  encryptVault,
  isEnvelope,
  type VaultEntry,
  type VaultEnvelope,
  type VaultKeys,
} from "./crypto";
import { readRemoteVault, saveRemoteVault, vaultInfo } from "./api";
export const VAULT_CACHE_KEY = "login-vault.encrypted.v1";
interface Cache {
  envelope: VaultEnvelope;
  revision: string;
  dirty: boolean;
}
function cached(): Cache | null {
  try {
    const data = JSON.parse(localStorage.getItem(VAULT_CACHE_KEY) || "null");
    return data &&
      isEnvelope(data.envelope) &&
      typeof data.revision === "string" &&
      typeof data.dirty === "boolean"
      ? data
      : null;
  } catch {
    return null;
  }
}
function remember(data: Cache) {
  localStorage.setItem(VAULT_CACHE_KEY, JSON.stringify(data));
}
export function useVault(cloudEnabled: boolean) {
  const [session, setSession] = useState<{
    entries: VaultEntry[];
    keys: VaultKeys;
    revision: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const epoch = useRef(0);
  const lock = useCallback(() => {
    epoch.current++;
    setSession(null);
    setBusy(false);
    setError("");
    setMessage("");
  }, []);
  useEffect(
    () => () => {
      epoch.current++;
    },
    [],
  );
  const unlocked = session !== null;
  useEffect(() => {
    if (!unlocked) return;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(lock, 10 * 60 * 1000);
    };
    reset();
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [unlocked, lock]);
  async function unlock(password: string, create: boolean, cloudOnly = false) {
    if (busy) return;
    const ticket = ++epoch.current;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const local = cloudOnly ? null : cached();
      let remote;
      try {
        remote = cloudEnabled ? await vaultInfo() : null;
      } catch {
        if (!local)
          throw Error(
            "Connect to the internet before opening this vault on a new device.",
          );
      }
      if (remote?.rounds && remote.rounds !== 310000)
        throw Error("Unsupported vault format. Update the app.");
      if (remote?.initialized && (!local?.dirty || cloudOnly)) {
        const keys = await deriveVaultKeys(password, remote.salt);
        const copy = await readRemoteVault(keys.token);
        const entries = await decryptVault(copy.envelope, keys);
        if (ticket !== epoch.current) return;
        remember({ ...copy, dirty: false });
        setSession({ entries, keys, revision: copy.revision });
        setMessage("Encrypted vault synced.");
      } else if (local) {
        const keys = await deriveVaultKeys(password, local.envelope.salt);
        const entries = await decryptVault(local.envelope, keys);
        if (ticket !== epoch.current) return;
        setSession({ entries, keys, revision: local.revision });
        setMessage(
          local.dirty
            ? cloudEnabled
              ? "Encrypted changes saved on this device. Use Sync vault to upload."
              : "Encrypted changes saved on this device."
            : "Opened the encrypted copy on this device.",
        );
        if (remote?.initialized && remote.revision !== local.revision)
          setError(
            "Another device has a newer vault. Export this encrypted copy before loading the cloud version.",
          );
      } else {
        if (!create)
          throw Error(
            "No vault found. Choose Create vault for your first use.",
          );
        if (password.length < 10)
          throw Error("Use a master password with at least 10 characters.");
        const keys = await deriveVaultKeys(password);
        const envelope = await encryptVault([], keys);
        let revision = "";
        if (cloudEnabled)
          revision = await saveRemoteVault(envelope, keys.token, "");
        if (ticket !== epoch.current) return;
        remember({ envelope, revision, dirty: !cloudEnabled });
        setSession({ entries: [], keys, revision });
        setMessage(
          cloudEnabled
            ? "Encrypted vault created and synced."
            : "Encrypted vault created on this device.",
        );
      }
    } catch (e) {
      if (ticket !== epoch.current) return;
      setError(
        e instanceof DOMException && e.name === "OperationError"
          ? "Incorrect master password or damaged encrypted data."
          : e instanceof Error
            ? e.message
            : "Could not unlock vault.",
      );
    } finally {
      if (ticket === epoch.current) setBusy(false);
    }
  }
  async function save(entries: VaultEntry[]) {
    if (!session || busy) return false;
    const ticket = epoch.current;
    setBusy(true);
    setError("");
    try {
      const envelope = await encryptVault(entries, session.keys);
      if (ticket !== epoch.current) return false;
      const copy = {
        envelope,
        revision: session.revision,
        dirty: true,
      };
      remember(copy);
      setSession({ ...session, entries });
      setMessage("Saved encrypted on this device.");
      if (cloudEnabled) {
        const revision = await saveRemoteVault(
          envelope,
          session.keys.token,
          session.revision,
        );
        if (ticket !== epoch.current) return false;
        remember({ envelope, revision, dirty: false });
        setSession({ ...session, entries, revision });
        setMessage("Encrypted vault synced.");
      }
      return true;
    } catch (e) {
      if (ticket === epoch.current)
        setError(e instanceof Error ? e.message : "Could not save vault.");
      return false;
    } finally {
      if (ticket === epoch.current) setBusy(false);
    }
  }
  async function sync() {
    if (session) await save(session.entries);
  }
  function exportEncrypted() {
    const copy = cached();
    if (!copy) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(copy, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "my-space-encrypted-vault.json";
    link.click();
    URL.revokeObjectURL(url);
  }
  async function importEncrypted(file: File) {
    try {
      if (file.size > 2_100_000) throw Error("Vault backup is too large.");
      const value = JSON.parse(await file.text());
      if (!value || !isEnvelope(value.envelope))
        throw Error("Choose an encrypted vault backup.");
      if (
        !confirm(
          "Replace the encrypted copy on this device? Export your existing vault first. The cloud copy will not be changed by importing.",
        )
      )
        return;
      remember({
        envelope: value.envelope,
        revision: typeof value.revision === "string" ? value.revision : "",
        dirty: true,
      });
      lock();
      setMessage(
        "Encrypted backup imported. Unlock with that vault's master password.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import vault.");
    }
  }
  return {
    session,
    busy,
    message,
    error,
    unlock,
    save,
    sync,
    lock,
    exportEncrypted,
    importEncrypted,
  };
}
