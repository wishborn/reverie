import { parsePreset, type Preset } from "../visual/preset";
export interface SavedPreset { id: string; preset: Preset; favourite: boolean; thumbnail: string; updated: number }
const DATABASE = "reverie-presets", STORE = "presets";
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Cannot open preset library"));
    request.onblocked = () => reject(new Error("Preset library is open in another tab"));
  });
}
async function transaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode), request = operation(tx.objectStore(STORE));
    let result: T;
    request.onsuccess = () => { result = request.result; };
    tx.oncomplete = () => { db.close(); resolve(result); };
    tx.onerror = () => { db.close(); reject(tx.error ?? new Error("Preset storage failed")); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error("Preset storage was interrupted")); };
  });
}
export async function listSaved(): Promise<SavedPreset[]> {
  const entries = await transaction<SavedPreset[]>("readonly", store => store.getAll());
  return entries.map(entry => ({ ...entry, preset: parsePreset(entry.preset) })).sort((a,b) => b.updated - a.updated);
}
export async function putSaved(entry: SavedPreset): Promise<void> {
  await transaction("readwrite", store => store.put({ ...entry, preset: parsePreset(entry.preset) }));
}
export async function deleteSaved(id: string): Promise<void> { await transaction("readwrite", store => store.delete(id)); }
export function newSaved(preset: Preset, thumbnail: string): SavedPreset {
  return { id: crypto.randomUUID(), preset: parsePreset(preset), thumbnail, favourite: false, updated: Date.now() };
}
