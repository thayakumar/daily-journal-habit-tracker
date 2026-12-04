import type { VaultKeys } from "./crypto";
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
