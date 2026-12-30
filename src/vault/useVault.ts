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
import { deviceVaultKeys, rememberVaultKeys, readBrowserList, writeBrowserList, type BrowserList } from "./device-access";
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
  const [opening, setOpening] = useState(true);
  const [browserList, setBrowserList] = useState<BrowserList | null>(null);
  const [needsConnection, setNeedsConnection] = useState(false);
  const epoch = useRef(0);
  const lock = useCallback(() => {
    epoch.current++;
    setSession(null);
    setBusy(false);
    setError("");
    setMessage("");
  }, []);
  const invalidate=useCallback(()=>{epoch.current++;},[]);
  const openDevice = useCallback(async () => {
    const ticket = ++epoch.current;
    setOpening(true);setBusy(true);setError("");
    try {
      const [deviceKeys, list] = await Promise.all([deviceVaultKeys(), readBrowserList()]);
      if (ticket !== epoch.current) return;
      setBrowserList(list);
      if (!deviceKeys && list) {
        setNeedsConnection(true);
        return;
      }
      let keys = deviceKeys, local = cached();
      let remote;
      try { remote = cloudEnabled ? await vaultInfo() : null; }
      catch { if (!local) throw Error("Connect to the internet to load your saved logins."); }
      if (ticket !== epoch.current) return;
      if(remote?.resetId && keys?.resetId!==remote.resetId) {
        await rememberVaultKeys(null);
        localStorage.removeItem(VAULT_CACHE_KEY);
        localStorage.removeItem("login-vault.recovery.v1");
        keys=null;local=null;
      }
      if(keys&&local&&keys.salt!==local.envelope.salt) {
        localStorage.removeItem(VAULT_CACHE_KEY);local=null;
      }
      if (!keys) {
        if (local || remote?.initialized) {setNeedsConnection(true);return;}
        const generated = await deriveVaultKeys(crypto.randomUUID()+crypto.randomUUID());
        generated.resetId=remote?.resetId;
        const envelope = await encryptVault([],generated);
        if (ticket !== epoch.current) return;
        await rememberVaultKeys(generated);
        remember({envelope,revision:"",dirty:true});
        setSession({entries:[],keys:generated,revision:""});
        if (cloudEnabled) {
          const revision = await saveRemoteVault(envelope,generated.token,"",generated.resetId);
          if (ticket !== epoch.current) return;
          remember({envelope,revision,dirty:false});
          setSession({entries:[],keys:generated,revision});
        }
        setNeedsConnection(false);return;
      }
      let copy = local;
      if (remote?.initialized && !local?.dirty) copy={...await readRemoteVault(keys.token,keys.resetId),dirty:false};
      if (!copy) throw Error("This device cannot find its saved login data. Try again when connected.");
      const entries = await decryptVault(copy.envelope,keys);
      if (ticket !== epoch.current) return;
      remember(copy);
      setSession({entries,keys,revision:copy.revision});setNeedsConnection(false);
      if (copy.dirty && cloudEnabled && remote && remote.revision === copy.revision) {
        const revision=await saveRemoteVault(copy.envelope,keys.token,copy.revision,keys.resetId);
        if(ticket!==epoch.current)return;
        remember({...copy,revision,dirty:false});setSession({entries,keys,revision});
      } else if(copy.dirty && remote?.initialized && remote.revision!==copy.revision) setError("Another device changed this list. Your changes are saved on this device.");
    } catch(e) {
      if(ticket===epoch.current)setError(e instanceof Error?e.message:"Could not load your saved logins.");
    } finally {if(ticket===epoch.current){setOpening(false);setBusy(false);}}
  },[cloudEnabled]);
  useEffect(()=>{
    let active=true;
    void Promise.resolve().then(()=>{if(active)void openDevice();});
    return()=>{active=false;invalidate();};
  },[openDevice,invalidate]);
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
        keys.resetId=remote.resetId;
        const copy = await readRemoteVault(keys.token,keys.resetId);
        const entries = await decryptVault(copy.envelope, keys);
        if (ticket !== epoch.current) return;
        remember({ ...copy, dirty: false });
        await rememberVaultKeys(keys);
        if (ticket !== epoch.current) return;
        setNeedsConnection(false);
        setSession({ entries, keys, revision: copy.revision });
        setMessage("Encrypted vault synced.");
      } else if (local) {
        const keys = await deriveVaultKeys(password, local.envelope.salt);
        keys.resetId=remote?.resetId;
        const entries = await decryptVault(local.envelope, keys);
        if (ticket !== epoch.current) return;
        await rememberVaultKeys(keys);
        if (ticket !== epoch.current) return;
        setNeedsConnection(false);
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
        keys.resetId=remote?.resetId;
        const envelope = await encryptVault([], keys);
        let revision = "";
        if (cloudEnabled)
          revision = await saveRemoteVault(envelope, keys.token, "",keys.resetId);
        if (ticket !== epoch.current) return;
        remember({ envelope, revision, dirty: !cloudEnabled });
        await rememberVaultKeys(keys);
        if (ticket !== epoch.current) return;
        setNeedsConnection(false);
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
  const save=useCallback(async (entries: VaultEntry[]) => {
    if (!session || busy) return false;
    const ticket = epoch.current;
    setBusy(true);
    setError("");
    let savedLocally=false;
    try {
      const envelope = await encryptVault(entries, session.keys);
      if (ticket !== epoch.current) return false;
      const copy = {
        envelope,
        revision: session.revision,
        dirty: true,
      };
      remember(copy);
      savedLocally=true;
      setSession({ ...session, entries });
      setMessage("Saved encrypted on this device.");
      if (cloudEnabled) {
        const revision = await saveRemoteVault(
          envelope,
          session.keys.token,
          session.revision,
          session.keys.resetId,
        );
        if (ticket !== epoch.current) return false;
        remember({ envelope, revision, dirty: false });
        setSession({ ...session, entries, revision });
        setMessage("Saved.");
      }
      return true;
    } catch (e) {
      if (ticket === epoch.current)
        setError(e instanceof Error ? e.message : "Could not save vault.");
      return ticket === epoch.current && savedLocally;
    } finally {
      if (ticket === epoch.current) setBusy(false);
    }
  },[session,busy,cloudEnabled]);
  async function saveBrowserList(entries: VaultEntry[]) {
    if (busy) return false;
    const ticket = epoch.current;
    setBusy(true);
    setError("");
    try {
      const updated = await writeBrowserList(entries, browserList?.revision ?? "");
      if (ticket !== epoch.current) return false;
      setBrowserList(updated);
      return true;
    } catch (e) {
      if (ticket === epoch.current)
        setError(e instanceof Error ? e.message : "Could not save this list.");
      return false;
    } finally {
      if (ticket === epoch.current) setBusy(false);
    }
  }
  async function sync() {
    if (session) await save(session.entries);
  }
  async function loadLatest() {
    if(!session||busy)return;
    const ticket=epoch.current;setBusy(true);setError("");
    try{
      const copy=await readRemoteVault(session.keys.token,session.keys.resetId);
      const entries=await decryptVault(copy.envelope,session.keys);
      if(ticket!==epoch.current)return;
      const pending=cached();
      if(pending?.dirty)localStorage.setItem("login-vault.recovery.v1",JSON.stringify(pending));
      remember({...copy,dirty:false});setSession({entries,keys:session.keys,revision:copy.revision});
    }catch(e){if(ticket===epoch.current)setError(e instanceof Error?e.message:"Could not load the latest logins.");}
    finally{if(ticket===epoch.current)setBusy(false);}
  }
  useEffect(()=>{
    if(!cloudEnabled || !session)return;
    const online=()=>{if(cached()?.dirty)void save(session.entries);};
    window.addEventListener("online",online);
    return()=>window.removeEventListener("online",online);
  },[cloudEnabled,session,save]);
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
      await rememberVaultKeys(null);
      setNeedsConnection(true);
      setMessage(
        "Encrypted backup imported. Unlock with that vault's master password.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import vault.");
    }
  }
  return {
    session,
    opening,
    needsConnection,
    browserList,
    saveBrowserList,
    retryOpen: openDevice,
    loadLatest,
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
