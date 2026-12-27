import Dexie, { type Table } from 'dexie';
import type {
  Asset,
  StudyLog,
  DocText,
  DocumentRecord,
  Folder,
  ID,
  Note,
  PageState,
  Setting,
  StateSnapshot,
  TableName,
  Version,
} from '../../core/types';
import type { ChangeListener, FullDump, StorageAdapter } from '../StorageAdapter';

export const DB_NAME = 'raf';

export class RafDB extends Dexie {
  folders!: Table<Folder, ID>;
  documents!: Table<DocumentRecord, ID>;
  versions!: Table<Version, ID>;
  assets!: Table<Asset, string>;
  pageState!: Table<PageState, ID>;
  stateSnapshots!: Table<StateSnapshot, ID>;
  notes!: Table<Note, ID>;
  settings!: Table<Setting, string>;
  texts!: Table<DocText, ID>;
  study!: Table<StudyLog, string>;

  constructor(name = DB_NAME) {
    super(name);
    this.version(1).stores({
      folders: 'id, parentId, order',
      documents: 'id, title, folderId, *tags, pinned, sourceUrl, createdAt, updatedAt, lastOpenedAt',
      versions: 'id, docId, createdAt',
      assets: 'hash, url',
      pageState: 'docId',
      stateSnapshots: 'id, docId, createdAt',
      notes: 'docId',
      settings: 'key',
      texts: 'docId',
    });
    // outbox: kaldırılan eşitleme özelliğinden kalma, kullanılmıyor. Şema değişmesin diye duruyor.
    this.version(2).stores({ outbox: 'key, ts' });
    this.version(3).stores({ study: 'id, docId, day' });
  }
}

/** Belge kaydını en yeni alan şemasına tamamlar (eski yedeklerle uyum). */
export function normalizeDoc(d: DocumentRecord): DocumentRecord {
  return {
    ...d,
    tags: Array.isArray(d.tags) ? d.tags : [],
    pinned: !!d.pinned,
    folderId: d.folderId ?? null,
    lastOpenedAt: d.lastOpenedAt ?? null,
    missingAssets: Array.isArray(d.missingAssets) ? d.missingAssets : [],
    offlineReady: d.offlineReady !== false,
    formAutosave: !!d.formAutosave,
  };
}

export class DexieAdapter implements StorageAdapter {
  readonly kind = 'dexie' as const;
  private listeners = new Set<ChangeListener>();
  private pending = new Set<TableName>();
  private flushQueued = false;

  constructor(readonly db: RafDB = new RafDB()) {}

  private changed(...tables: TableName[]) {
    tables.forEach((t) => this.pending.add(t));
    if (this.flushQueued) return;
    this.flushQueued = true;
    queueMicrotask(() => {
      this.flushQueued = false;
      const set = new Set(this.pending);
      this.pending.clear();
      this.listeners.forEach((l) => l(set));
    });
  }

  subscribe(listener: ChangeListener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // Klasörler
  listFolders() {
    return this.db.folders.orderBy('order').toArray();
  }
  getFolder(id: ID) {
    return this.db.folders.get(id);
  }
  async putFolder(folder: Folder) {
    await this.db.folders.put(folder);
    this.changed('folders');
  }
  async deleteFolder(id: ID) {
    await this.db.transaction('rw', this.db.folders, this.db.documents, async () => {
      const all = await this.db.folders.toArray();
      const target = all.find((f) => f.id === id);
      const parent = target?.parentId ?? null;
      // Alt klasörler ve belgeler bir üst klasöre taşınır; hiçbir belge silinmez.
      await Promise.all(
        all.filter((f) => f.parentId === id).map((f) => this.db.folders.update(f.id, { parentId: parent })),
      );
      await this.db.documents.where('folderId').equals(id).modify({ folderId: parent });
      await this.db.folders.delete(id);
    });
    this.changed('folders', 'documents');
  }

  // Belgeler
  async listDocuments() {
    return (await this.db.documents.toArray()).map(normalizeDoc);
  }
  async getDocument(id: ID) {
    const d = await this.db.documents.get(id);
    return d ? normalizeDoc(d) : undefined;
  }
  async putDocument(doc: DocumentRecord) {
    await this.db.documents.put(doc);
    this.changed('documents');
  }
  async updateDocument(id: ID, patch: Partial<DocumentRecord>) {
    await this.db.documents.update(id, patch);
    this.changed('documents');
  }
  async deleteDocument(id: ID) {
    const db = this.db;
    await db.transaction(
      'rw',
      [db.documents, db.versions, db.pageState, db.stateSnapshots, db.notes, db.texts, db.study],
      async () => {
        await db.study.where('docId').equals(id).delete();
        await db.versions.where('docId').equals(id).delete();
        await db.stateSnapshots.where('docId').equals(id).delete();
        await db.pageState.delete(id);
        await db.notes.delete(id);
        await db.texts.delete(id);
        await db.documents.delete(id);
      },
    );
    this.changed('documents', 'versions', 'pageState', 'stateSnapshots', 'notes', 'texts', 'study');
  }

  // Sürümler
  async listVersions(docId: ID) {
    const list = await this.db.versions.where('docId').equals(docId).toArray();
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }
  getVersion(id: ID) {
    return this.db.versions.get(id);
  }
  async putVersion(v: Version) {
    await this.db.versions.put(v);
    this.changed('versions');
  }
  async deleteVersion(id: ID) {
    await this.db.versions.delete(id);
    this.changed('versions');
  }

  // Varlıklar
  getAsset(hash: string) {
    return this.db.assets.get(hash);
  }
  async hasAsset(hash: string) {
    return (await this.db.assets.where('hash').equals(hash).count()) > 0;
  }
  async putAsset(a: Asset) {
    await this.db.assets.put(a);
    this.changed('assets');
  }
  async listAssetMeta() {
    const out: Array<Omit<Asset, 'blob'>> = [];
    await this.db.assets.each((a) => {
      out.push({ hash: a.hash, url: a.url, mime: a.mime, size: a.size ?? a.blob?.size ?? 0 });
    });
    return out;
  }
  async deleteAssets(hashes: string[]) {
    await this.db.assets.bulkDelete(hashes);
    this.changed('assets');
  }

  // Sayfa durumu
  getPageState(docId: ID) {
    return this.db.pageState.get(docId);
  }
  async putPageState(s: PageState) {
    await this.db.pageState.put(s);
    this.changed('pageState');
  }
  async listSnapshots(docId: ID) {
    const list = await this.db.stateSnapshots.where('docId').equals(docId).toArray();
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }
  getSnapshot(id: ID) {
    return this.db.stateSnapshots.get(id);
  }
  async putSnapshot(s: StateSnapshot) {
    await this.db.stateSnapshots.put(s);
    this.changed('stateSnapshots');
  }
  async deleteSnapshot(id: ID) {
    await this.db.stateSnapshots.delete(id);
    this.changed('stateSnapshots');
  }

  // Notlar
  getNote(docId: ID) {
    return this.db.notes.get(docId);
  }
  async putNote(n: Note) {
    await this.db.notes.put(n);
    this.changed('notes');
  }

  async deleteNote(docId: ID) {
    await this.db.notes.delete(docId);
    this.changed('notes');
  }

  // Arama metni
  listTexts() {
    return this.db.texts.toArray();
  }
  getText(docId: ID) {
    return this.db.texts.get(docId);
  }
  async putText(t: DocText) {
    await this.db.texts.put(t);
    this.changed('texts');
  }

  // Ayarlar
  async getSetting<T>(key: string) {
    return (await this.db.settings.get(key))?.value as T | undefined;
  }
  async setSetting<T>(key: string, value: T) {
    await this.db.settings.put({ key, value });
    this.changed('settings');
  }

  // Çalışma süresi
  listStudy() {
    return this.db.study.toArray();
  }
  getStudy(id: string) {
    return this.db.study.get(id);
  }
  async putStudy(s: StudyLog) {
    await this.db.study.put(s);
    this.changed('study');
  }

  async exportAll(): Promise<FullDump> {
    const db = this.db;
    return db.transaction('r', db.tables.filter((t) => t.name !== 'outbox'), async () => ({
      folders: await db.folders.toArray(),
      documents: (await db.documents.toArray()).map(normalizeDoc),
      versions: await db.versions.toArray(),
      assets: await db.assets.toArray(),
      pageState: await db.pageState.toArray(),
      stateSnapshots: await db.stateSnapshots.toArray(),
      notes: await db.notes.toArray(),
      texts: await db.texts.toArray(),
      study: await db.study.toArray(),
      settings: await db.settings.toArray(),
    }));
  }

  async importAll(dump: FullDump, mode: 'merge' | 'replace') {
    const db = this.db;
    await db.transaction('rw', db.tables, async () => {
      if (mode === 'replace') {
        await Promise.all(db.tables.filter((t) => t.name !== 'settings' && t.name !== 'outbox').map((t) => t.clear()));
        await db.folders.bulkPut(dump.folders);
        await db.documents.bulkPut(dump.documents.map(normalizeDoc));
        await db.versions.bulkPut(dump.versions);
        await db.assets.bulkPut(dump.assets);
        await db.pageState.bulkPut(dump.pageState);
        await db.stateSnapshots.bulkPut(dump.stateSnapshots);
        await db.notes.bulkPut(dump.notes);
        await db.texts.bulkPut(dump.texts);
        await db.study.bulkPut(dump.study ?? []);
      } else {
        // Birleştirme: olmayan kayıtları ekle; ikisinde de varsa daha yeni olanı tut.
        const newer = async <T extends Record<string, any>>(
          table: Table<T, any>,
          rows: T[],
          key: keyof T,
          stamp: keyof T,
        ) => {
          for (const row of rows) {
            const cur = await table.get(row[key]);
            if (!cur || (Number(row[stamp]) || 0) >= (Number(cur[stamp]) || 0)) await table.put(row);
          }
        };
        const missing = async <T extends Record<string, any>>(table: Table<T, any>, rows: T[], key: keyof T) => {
          for (const row of rows) if (!(await table.get(row[key]))) await table.put(row);
        };
        await missing(db.folders, dump.folders, 'id');
        await newer(db.documents, dump.documents.map(normalizeDoc), 'id', 'updatedAt');
        await missing(db.versions, dump.versions, 'id');
        await missing(db.assets, dump.assets, 'hash');
        await newer(db.pageState, dump.pageState, 'docId', 'updatedAt');
        await missing(db.stateSnapshots, dump.stateSnapshots, 'id');
        await newer(db.notes, dump.notes, 'docId', 'updatedAt');
        await db.texts.bulkPut(dump.texts);
        await newer(db.study, dump.study ?? [], 'id', 'updatedAt');
      }
      for (const s of dump.settings) {
        if (mode === 'replace' || !(await db.settings.get(s.key))) await db.settings.put(s);
      }
    });
    this.changed(
      'folders',
      'documents',
      'versions',
      'assets',
      'pageState',
      'stateSnapshots',
      'notes',
      'texts',
      'settings',
      'study',
    );
  }

  async clearAll() {
    const db = this.db;
    await db.transaction('rw', db.tables, async () => {
      await Promise.all(db.tables.map((t) => t.clear()));
    });
    this.changed(
      'folders',
      'documents',
      'versions',
      'assets',
      'pageState',
      'stateSnapshots',
      'notes',
      'texts',
      'settings',
      'study',
    );
  }
}
