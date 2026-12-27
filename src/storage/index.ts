import { DexieAdapter } from './dexie/DexieAdapter';
import { mergeAccountLibraries, type LegacyMergeResult } from './legacyAccounts';
import type { StorageAdapter } from './StorageAdapter';

export type { StorageAdapter, FullDump } from './StorageAdapter';

let instance: StorageAdapter | null = null;
let opening: Promise<LegacyMergeResult> | null = null;

/** Bu cihazdaki kitaplık. Tüm veriler yalnızca burada (IndexedDB) durur. */
export function getStorage(): StorageAdapter {
  if (!instance) instance = new DexieAdapter();
  return instance;
}

export function setStorage(adapter: StorageAdapter) {
  instance = adapter;
}

/** Açılışta bir kez çağrılır: kitaplığı açar ve varsa eski hesap kitaplıklarını içine kopyalar. */
export function openLibrary(): Promise<LegacyMergeResult> {
  opening ??= mergeAccountLibraries(getStorage() as DexieAdapter);
  return opening;
}
