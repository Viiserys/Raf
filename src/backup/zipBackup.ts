import JSZip from 'jszip';
import type { FullDump, StorageAdapter } from '../storage/StorageAdapter';
import type { Asset, DocumentRecord, Note, PageState, StateSnapshot, Version } from '../core/types';

/**
 * Tam yedek biçimi (2. aşamadaki ~/Raf/ klasör yapısıyla aynı mantık):
 *   manifest.json
 *   docs/<id>/document.json, state.json, notes.md, note.json, snapshots.json, text.txt
 *   docs/<id>/versions/<vid>.html + <vid>.json
 *   assets/index.json, assets/<sha256>
 */
export const BACKUP_FORMAT = 1;

/** Yedeğe alınmayacak (cihaza özel / serileştirilemez) ayarlar. */
const LOCAL_ONLY_SETTINGS = new Set(['autoBackupDir', 'autoBackupLog', 'persistAsked']);

function jsonSafe(v: unknown): boolean {
  try {
    if (typeof FileSystemHandle !== 'undefined' && v instanceof FileSystemHandle) return false;
    JSON.stringify(v);
    return true;
  } catch {
    return false;
  }
}

export async function buildBackupZip(storage: StorageAdapter): Promise<Blob> {
  const dump = await storage.exportAll();
  const zip = new JSZip();
  const settings = dump.settings.filter((s) => !LOCAL_ONLY_SETTINGS.has(s.key) && jsonSafe(s.value));
  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        app: 'raf',
        format: BACKUP_FORMAT,
        exportedAt: new Date().toISOString(),
        counts: {
          documents: dump.documents.length,
          versions: dump.versions.length,
          assets: dump.assets.length,
          folders: dump.folders.length,
        },
        folders: dump.folders,
        settings,
      },
      null,
      2,
    ),
  );
  const byDoc = <T extends { docId: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    rows.forEach((r) => m.set(r.docId, [...(m.get(r.docId) ?? []), r]));
    return m;
  };
  const versions = byDoc(dump.versions);
  const snaps = byDoc(dump.stateSnapshots);
  const states = new Map(dump.pageState.map((s) => [s.docId, s]));
  const notes = new Map(dump.notes.map((n) => [n.docId, n]));
  const texts = new Map(dump.texts.map((t) => [t.docId, t.text]));

  for (const d of dump.documents) {
    const dir = zip.folder(`docs/${d.id}`)!;
    dir.file('document.json', JSON.stringify(d, null, 2));
    const st = states.get(d.id);
    if (st) dir.file('state.json', JSON.stringify(st, null, 2));
    const n = notes.get(d.id);
    if (n) {
      dir.file('notes.md', n.markdown);
      dir.file('note.json', JSON.stringify({ updatedAt: n.updatedAt }));
    }
    const sn = snaps.get(d.id);
    if (sn?.length) dir.file('snapshots.json', JSON.stringify(sn, null, 2));
    const tx = texts.get(d.id);
    if (tx) dir.file('text.txt', tx);
    for (const v of versions.get(d.id) ?? []) {
      dir.file(`versions/${v.id}.html`, v.html);
      dir.file(`versions/${v.id}.json`, JSON.stringify({ id: v.id, docId: v.docId, createdAt: v.createdAt, note: v.note }));
    }
  }
  zip.file('study.json', JSON.stringify(dump.study ?? []));
  zip.file(
    'assets/index.json',
    JSON.stringify(dump.assets.map((a) => ({ hash: a.hash, url: a.url, mime: a.mime, size: a.size ?? a.blob.size }))),
  );
  for (const a of dump.assets) zip.file(`assets/${a.hash}`, a.blob);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export class BackupFormatError extends Error {}

export async function parseBackupZip(file: Blob): Promise<FullDump> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new BackupFormatError('Dosya geçerli bir .zip değil.');
  }
  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) throw new BackupFormatError('Bu bir Raf yedeği değil (manifest.json yok).');
  const manifest = JSON.parse(await manifestFile.async('string'));
  if (manifest.app !== 'raf') throw new BackupFormatError('Bu bir Raf yedeği değil.');
  if (manifest.format > BACKUP_FORMAT) throw new BackupFormatError('Bu yedek daha yeni bir Raf sürümüyle alınmış.');

  const dump: FullDump = {
    folders: manifest.folders ?? [],
    documents: [],
    versions: [],
    assets: [],
    pageState: [],
    stateSnapshots: [],
    notes: [],
    texts: [],
    study: [],
    settings: manifest.settings ?? [],
  };

  const studyFile = zip.file('study.json');
  if (studyFile) dump.study = JSON.parse(await studyFile.async('string'));

  const docIds = new Set<string>();
  zip.forEach((path) => {
    const m = /^docs\/([^/]+)\/document\.json$/.exec(path);
    if (m) docIds.add(m[1]);
  });

  for (const id of docIds) {
    const base = `docs/${id}/`;
    const read = (p: string) => zip.file(base + p)?.async('string');
    dump.documents.push(JSON.parse((await read('document.json'))!) as DocumentRecord);
    const st = await read('state.json');
    if (st) dump.pageState.push(JSON.parse(st) as PageState);
    const md = await read('notes.md');
    if (md != null) {
      const meta = JSON.parse((await read('note.json')) ?? '{}');
      dump.notes.push({ docId: id, markdown: md, updatedAt: meta.updatedAt ?? Date.now() } as Note);
    }
    const sn = await read('snapshots.json');
    if (sn) dump.stateSnapshots.push(...(JSON.parse(sn) as StateSnapshot[]));
    const tx = await read('text.txt');
    if (tx != null) dump.texts.push({ docId: id, text: tx });
    const versionFiles = zip.file(new RegExp(`^docs/${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/versions/[^/]+\\.json$`));
    for (const vf of versionFiles) {
      const meta = JSON.parse(await vf.async('string'));
      const html = await zip.file(vf.name.replace(/\.json$/, '.html'))?.async('string');
      if (html == null) continue;
      dump.versions.push({ ...meta, html } as Version);
    }
  }

  const idx = zip.file('assets/index.json');
  if (idx) {
    const list = JSON.parse(await idx.async('string')) as Array<Omit<Asset, 'blob'>>;
    for (const meta of list) {
      const f = zip.file(`assets/${meta.hash}`);
      if (!f) continue;
      const bytes = await f.async('uint8array');
      dump.assets.push({ ...meta, size: bytes.length, blob: new Blob([bytes as BlobPart], { type: meta.mime }) });
    }
  }
  return dump;
}

export function backupFileName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `raf-yedek-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.zip`;
}
