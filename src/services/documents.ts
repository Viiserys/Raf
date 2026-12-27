import type { DocumentRecord, ID, PageState, StateSnapshot, Version } from '../core/types';
import { emptyPageState } from '../core/types';
import { ASSET_RE } from '../core/snapshot/resources';
import { uid, utf8Size } from '../core/util';
import { extractTextFromHtml } from '../core/text';
import { getStorage } from '../storage';

export interface NewDocInput {
  title: string;
  html: string;
  text: string;
  folderId: ID | null;
  sourceUrl?: string;
  fileName?: string;
  offlineReady: boolean;
  missingAssets: string[];
  note?: string;
  tags?: string[];
}

export async function computeDocSize(html: string): Promise<number> {
  const st = getStorage();
  let size = utf8Size(html);
  const seen = new Set<string>();
  for (const m of html.matchAll(ASSET_RE)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    const a = await st.getAsset(m[1]);
    if (a) size += a.size ?? a.blob.size;
  }
  return size;
}

export async function createDocument(input: NewDocInput): Promise<DocumentRecord> {
  const st = getStorage();
  const now = Date.now();
  const id = uid('d');
  const version: Version = { id: uid('v'), docId: id, html: input.html, createdAt: now, note: input.note ?? 'İlk sürüm' };
  const doc: DocumentRecord = {
    id,
    title: input.title,
    folderId: input.folderId,
    tags: input.tags ?? [],
    pinned: false,
    sourceUrl: input.sourceUrl,
    fileName: input.fileName,
    currentVersionId: version.id,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: null,
    sizeBytes: await computeDocSize(input.html),
    offlineReady: input.offlineReady,
    missingAssets: input.missingAssets,
    // Sayfadaki seçimler/girdiler varsayılan olarak hatırlanır (Durum menüsünden kapatılabilir)
    formAutosave: true,
  };
  await st.putVersion(version);
  await st.putPageState(emptyPageState(id));
  await st.putText({ docId: id, text: input.text });
  await st.putDocument(doc);
  return doc;
}

/** Var olan belgeye yeni sürüm ekler. Sayfa durumu (pageState) korunur. */
export async function addVersion(
  docId: ID,
  input: Pick<NewDocInput, 'html' | 'text' | 'offlineReady' | 'missingAssets'> & { note: string; title?: string },
): Promise<Version> {
  const st = getStorage();
  const now = Date.now();
  const v: Version = { id: uid('v'), docId, html: input.html, createdAt: now, note: input.note };
  await st.putVersion(v);
  await st.putText({ docId, text: input.text });
  await st.updateDocument(docId, {
    currentVersionId: v.id,
    updatedAt: now,
    offlineReady: input.offlineReady,
    missingAssets: input.missingAssets,
    sizeBytes: await computeDocSize(input.html),
    ...(input.title ? { title: input.title } : {}),
  });
  return v;
}

/** Eski bir sürümü, onun kopyası olan yeni bir sürüm oluşturarak geri yükler (geçmiş doğrusal kalır). */
export async function restoreVersion(docId: ID, versionId: ID): Promise<Version | null> {
  const st = getStorage();
  const old = await st.getVersion(versionId);
  if (!old || old.docId !== docId) return null;
  const doc = await st.getDocument(docId);
  return addVersion(docId, {
    html: old.html,
    text: extractTextFromHtml(old.html),
    offlineReady: doc?.offlineReady ?? true,
    missingAssets: doc?.missingAssets ?? [],
    note: `${new Date(old.createdAt).toLocaleString('tr-TR')} sürümünden geri yüklendi`,
  });
}

export function findDuplicates(
  docs: DocumentRecord[],
  probe: { title: string; sourceUrl?: string; fileName?: string },
): DocumentRecord[] {
  const t = probe.title.trim().toLocaleLowerCase('tr');
  return docs.filter(
    (d) =>
      d.title.trim().toLocaleLowerCase('tr') === t ||
      (!!probe.sourceUrl && d.sourceUrl === probe.sourceUrl) ||
      (!!probe.fileName && d.fileName === probe.fileName),
  );
}

export async function markOpened(docId: ID) {
  await getStorage().updateDocument(docId, { lastOpenedAt: Date.now() });
}

export async function takeSnapshot(docId: ID, label?: string): Promise<StateSnapshot> {
  const st = getStorage();
  const ps = (await st.getPageState(docId)) ?? emptyPageState(docId);
  const snap: StateSnapshot = {
    id: uid('s'),
    docId,
    createdAt: Date.now(),
    label: label || new Date().toLocaleString('tr-TR'),
    data: { local: { ...ps.local }, form: { ...ps.form }, scrollY: ps.scrollY },
  };
  await st.putSnapshot(snap);
  return snap;
}

export async function applyPageState(docId: ID, data: Pick<PageState, 'local' | 'form' | 'scrollY'>) {
  await getStorage().putPageState({ docId, ...data, updatedAt: Date.now() });
}

export async function resetPageState(docId: ID) {
  await getStorage().putPageState({ ...emptyPageState(docId), updatedAt: Date.now() });
}

/** Hiçbir sürümün (ve CSS varlıklarının) referans vermediği varlıkları bulur. */
export async function findUnusedAssets(): Promise<Array<{ hash: string; url: string; size: number }>> {
  const st = getStorage();
  const docs = await st.listDocuments();
  const used = new Set<string>();
  for (const d of docs) {
    for (const v of await st.listVersions(d.id)) for (const m of v.html.matchAll(ASSET_RE)) used.add(m[1]);
  }
  const metas = await st.listAssetMeta();
  // CSS varlıklarının içindeki referansları özyinelemeli takip et
  const queue = Array.from(used);
  while (queue.length) {
    const h = queue.pop()!;
    const meta = metas.find((m) => m.hash === h);
    if (!meta || meta.mime !== 'text/css') continue;
    const a = await st.getAsset(h);
    if (!a) continue;
    const css = await a.blob.text();
    for (const m of css.matchAll(ASSET_RE)) {
      if (!used.has(m[1])) {
        used.add(m[1]);
        queue.push(m[1]);
      }
    }
  }
  return metas.filter((m) => !used.has(m.hash)).map((m) => ({ hash: m.hash, url: m.url, size: m.size }));
}

/**
 * Bir kerelik geçiş: ilk sürümde form kaydetme varsayılan olarak kapalıydı.
 * Mevcut belgelerde açılır (kitaplık başına bir kez).
 */
export async function migrateFormAutosaveDefault() {
  const st = getStorage();
  if (await st.getSetting('formAutosaveDefaultOn')) return;
  for (const d of await st.listDocuments()) {
    if (!d.formAutosave) await st.updateDocument(d.id, { formAutosave: true });
  }
  await st.setSetting('formAutosaveDefaultOn', true);
}
