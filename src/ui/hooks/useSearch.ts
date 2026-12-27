import { useEffect } from 'react';
import { SearchIndex } from '../../core/search';
import { getStorage } from '../../storage';

const textCache = new Map<string, string>();

export const searchIndex = new SearchIndex();

let syncing: Promise<void> | null = null;

export async function syncSearchIndex() {
  if (syncing) return syncing;
  syncing = (async () => {
    const st = getStorage();
    const [docs, texts] = await Promise.all([st.listDocuments(), st.listTexts()]);
    textCache.clear();
    texts.forEach((t) => textCache.set(t.docId, t.text));
    searchIndex.sync(docs, textCache);
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

export const getDocText = (id: string) => textCache.get(id) ?? '';

/** Arama indeksini belgelerle eşit tutar. */
export function useSearchSync() {
  useEffect(() => {
    void syncSearchIndex();
    return getStorage().subscribe((t) => {
      if (t.has('documents') || t.has('texts')) void syncSearchIndex();
    });
  }, []);
}
