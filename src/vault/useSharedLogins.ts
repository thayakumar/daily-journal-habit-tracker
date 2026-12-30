import { useCallback, useEffect, useRef, useState } from "react";
import { getApiUrl } from "../lib/sheets-api";
import { isVaultEntries, type VaultEntry } from "./crypto";
import { readBrowserList } from "./device-access";
import { LINK_EVENT, linkKey } from "./link";

const COPIED = "shared-logins.copied.v1";
interface List {
  entries: VaultEntry[];
  revision: string;
}
class ApiError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

async function call(key: string, body: Record<string, unknown>) {
  let response: Response;
  try {
    response = await fetch(new URL("/logins", getApiUrl()), {
      method: "POST",
      cache: "no-store",
      body: JSON.stringify({ ...body, key }),
    });
  } catch {
    throw Error("Could not reach your login list. Check your internet and try again.");
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success !== true || typeof data.revision !== "string")
    throw new ApiError(data.error || "Could not load your logins.", data.code || "");
  return data;
}
async function read(key: string): Promise<List> {
  const data = await call(key, { action: "read" });
  if (!isVaultEntries(data.entries)) throw Error("Could not read your logins.");
  return { entries: data.entries, revision: data.revision };
}
async function write(key: string, entries: VaultEntry[], expectedRevision: string): Promise<List> {
  const data = await call(key, { action: "save", entries, expectedRevision });
  return { entries, revision: data.revision };
}

/** Copies logins typed into the earlier browser-only list once; the original stays in place. */
async function copyBrowserLogins(key: string, list: List): Promise<List> {
  if (localStorage.getItem(COPIED)) return list;
  const old = (await readBrowserList())?.entries ?? [];
  const known = new Set(list.entries.map((entry) => entry.id));
  const missing = old.filter((entry) => !known.has(entry.id));
  const next = missing.length
    ? await write(key, [...list.entries, ...missing], list.revision)
    : list;
  localStorage.setItem(COPIED, "1");
  return next;
}

export function useSharedLogins() {
  const [key, setKey] = useState(linkKey);
  const [list, setList] = useState<List | null>(null);
  const [badLink, setBadLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const working = useRef(false);

  const load = useCallback(async () => {
    if (!key || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      const latest = await read(key);
      setList(latest);
      setBadLink(false);
      setError("");
      try {
        setList(await copyBrowserLogins(key, latest));
      } catch {
        setError("Logins saved earlier in this browser could not be copied yet. They are still safe here. Reload to try again.");
      }
    } catch (e) {
      setBadLink(e instanceof ApiError && e.code === "BAD_LINK");
      setError(e instanceof Error ? e.message : "Could not load your logins.");
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, [key]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    const visible = () => {
      if (document.visibilityState === "visible") void load();
    };
    const changed = () => {
      setList(null);
      setBadLink(false);
      setError("");
      setKey(linkKey());
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("online", visible);
    window.addEventListener(LINK_EVENT, changed);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("online", visible);
      window.removeEventListener(LINK_EVENT, changed);
    };
  }, [load]);

  async function save(entries: VaultEntry[]) {
    if (!list || working.current) return false;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      setList(await write(key, entries, list.revision));
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.code === "CONFLICT") {
        try {
          setList(await read(key));
          setError("Another device just changed this list. The latest list is loaded, so please save again.");
        } catch {
          setError("Another device changed this list. Reload, then save again.");
        }
      } else setError(e instanceof Error ? e.message : "Could not save.");
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return { key, list, badLink, busy, error, load, save };
}
