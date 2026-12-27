import type {
  Asset,
  DocText,
  StudyLog,
  DocumentRecord,
  Folder,
  ID,
  Note,
  PageState,
  StateSnapshot,
  TableName,
  Version,
} from '../core/types';

export type ChangeListener = (tables: Set<TableName>) => void;

/**
 * Uygulamanın tek veri arayüzü. UI ve çekirdek mantık yalnızca bunu bilir.
 * PWA: DexieAdapter (IndexedDB). 2. aşama (Tauri): ~/Raf/ klasör yapısı üzerinde FsAdapter.
 */
export interface StorageAdapter {
  readonly kind: 'dexie' | 'fs' | 'memory';

  // Klasörler
  listFolders(): Promise<Folder[]>;
  getFolder(id: ID): Promise<Folder | undefined>;
  putFolder(folder: Folder): Promise<void>;
  deleteFolder(id: ID): Promise<void>;

  // Belgeler
  listDocuments(): Promise<DocumentRecord[]>;
  getDocument(id: ID): Promise<DocumentRecord | undefined>;
  putDocument(doc: DocumentRecord): Promise<void>;
  updateDocument(id: ID, patch: Partial<DocumentRecord>): Promise<void>;
  /** Belgeyi ve ona bağlı tüm sürüm, durum, not, kopyaları siler. */
  deleteDocument(id: ID): Promise<void>;

  // Sürümler
  listVersions(docId: ID): Promise<Version[]>;
  getVersion(id: ID): Promise<Version | undefined>;
  putVersion(v: Version): Promise<void>;
  deleteVersion(id: ID): Promise<void>;

  // Varlıklar (sha256 ile tekilleştirilmiş)
  getAsset(hash: string): Promise<Asset | undefined>;
  hasAsset(hash: string): Promise<boolean>;
  putAsset(a: Asset): Promise<void>;
  listAssetMeta(): Promise<Array<Omit<Asset, 'blob'>>>;
  deleteAssets(hashes: string[]): Promise<void>;

  // Sayfa durumu
  getPageState(docId: ID): Promise<PageState | undefined>;
  putPageState(s: PageState): Promise<void>;

  listSnapshots(docId: ID): Promise<StateSnapshot[]>;
  getSnapshot(id: ID): Promise<StateSnapshot | undefined>;
  putSnapshot(s: StateSnapshot): Promise<void>;
  deleteSnapshot(id: ID): Promise<void>;

  // Notlar
  getNote(docId: ID): Promise<Note | undefined>;
  putNote(n: Note): Promise<void>;
  deleteNote(docId: ID): Promise<void>;

  // Arama metni
  listTexts(): Promise<DocText[]>;
  getText(docId: ID): Promise<DocText | undefined>;
  putText(t: DocText): Promise<void>;

  // Çalışma süresi
  listStudy(): Promise<StudyLog[]>;
  getStudy(id: string): Promise<StudyLog | undefined>;
  putStudy(s: StudyLog): Promise<void>;

  // Ayarlar
  getSetting<T>(key: string): Promise<T | undefined>;
  setSetting<T>(key: string, value: T): Promise<void>;

  /** Tüm veriyi topluca okumak/yazmak (yedek). */
  exportAll(): Promise<FullDump>;
  importAll(dump: FullDump, mode: 'merge' | 'replace'): Promise<void>;
  clearAll(): Promise<void>;

  subscribe(listener: ChangeListener): () => void;
}

export interface FullDump {
  folders: Folder[];
  documents: DocumentRecord[];
  versions: Version[];
  assets: Asset[];
  pageState: PageState[];
  stateSnapshots: StateSnapshot[];
  notes: Note[];
  texts: DocText[];
  /** Eski yedeklerde bulunmayabilir. */
  study?: StudyLog[];
  settings: Array<{ key: string; value: unknown }>;
}
