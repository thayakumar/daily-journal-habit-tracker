import { decryptVault, deriveVaultKeys, encryptVault, type VaultEnvelope, type VaultEntry, type VaultKeys } from "./crypto";
const DATABASE = "my-space-vault-device";
const STORE = "access";
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(DATABASE,1);
    request.onupgradeneeded=()=>request.result.createObjectStore(STORE);
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(Error("Could not remember this device. Allow browser storage for this site."));
  });
}
export async function deviceVaultKeys(): Promise<VaultKeys | null> {
  const db=await database();
  try{return await new Promise((resolve,reject)=>{
    const request=db.transaction(STORE,"readonly").objectStore(STORE).get("current");
    request.onsuccess=()=>resolve(request.result??null);
    request.onerror=()=>reject(request.error);
  });}finally{db.close();}
}
export async function rememberVaultKeys(keys: VaultKeys | null): Promise<void> {
  const db=await database();
  try{await new Promise<void>((resolve,reject)=>{
    const transaction=db.transaction(STORE,"readwrite");
    if(keys)transaction.objectStore(STORE).put(keys,"current");
    else transaction.objectStore(STORE).delete("current");
    transaction.oncomplete=()=>resolve();
    transaction.onerror=()=>reject(transaction.error);
    transaction.onabort=()=>reject(transaction.error??Error("Could not remember this device."));
  });}finally{db.close();}
}

// This list never shares a key, cache or sync path with the connected vault.
const BROWSER_LIST = "browser-only-v1";
interface BrowserRecord {
  keys: VaultKeys;
  envelope: VaultEnvelope;
}
export interface BrowserList {
  entries: VaultEntry[];
  revision: string;
}

export async function readBrowserList(): Promise<BrowserList | null> {
  const db = await database();
  try {
    const record = await new Promise<BrowserRecord | undefined>((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get(BROWSER_LIST);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!record) return null;
    return {
      entries: await decryptVault(record.envelope, record.keys),
      revision: record.envelope.iv,
    };
  } finally {
    db.close();
  }
}

export async function writeBrowserList(entries: VaultEntry[], expected: string): Promise<BrowserList> {
  const keys = await deriveVaultKeys(crypto.randomUUID() + crypto.randomUUID());
  const envelope = await encryptVault(entries, keys);
  const db = await database();
  try {
    // Check and replace in one transaction so stale tabs can't overwrite a newer list.
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const request = store.get(BROWSER_LIST);
      request.onsuccess = () => {
        if ((request.result?.envelope.iv ?? "") !== expected) {
          reject(Error("This list changed in another tab. Reload before editing."));
          tx.abort();
          return;
        }
        store.put({ keys, envelope }, BROWSER_LIST);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? Error("Could not save this list."));
    });
    return { entries, revision: envelope.iv };
  } finally {
    db.close();
  }
}
