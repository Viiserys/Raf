export type ID = string;

export interface Folder {
  id: ID;
  name: string;
  parentId: ID | null;
  color: string;
  emoji: string;
  order: number;
}

export interface DocumentRecord {
  id: ID;
  title: string;
  folderId: ID | null;
  tags: string[];
  pinned: boolean;
  sourceUrl?: string;
  /** Orijinal dosya adı (yinelenen kontrolü ve gösterim için). */
  fileName?: string;
  currentVersionId: ID;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number | null;
  sizeBytes: number;
  offlineReady: boolean;
  /** Alınamayan dış kaynakların orijinal URL'leri. */
  missingAssets: string[];
  formAutosave: boolean;
  /** Kart kapağı için isteğe bağlı emoji / renk. */
  emoji?: string;
  color?: string;
}

export interface Version {
  id: ID;
  docId: ID;
  html: string;
  createdAt: number;
  note: string;
}

export interface Asset {
  hash: string;
  url: string;
  mime: string;
  blob: Blob;
  size: number;
}

export interface PageState {
  docId: ID;
  local: Record<string, string>;
  form: Record<string, string>;
  scrollY: number;
  updatedAt: number;
}

export interface StateSnapshot {
  id: ID;
  docId: ID;
  createdAt: number;
  label: string;
  data: Pick<PageState, 'local' | 'form' | 'scrollY'>;
}

export interface Note {
  docId: ID;
  markdown: string;
  updatedAt: number;
}

export interface Setting<T = unknown> {
  key: string;
  value: T;
}

/** Arama indeksi için belgenin görünen metni. */
export interface DocText {
  docId: ID;
  text: string;
}

export type TableName =
  | 'folders'
  | 'documents'
  | 'versions'
  | 'assets'
  | 'pageState'
  | 'stateSnapshots'
  | 'notes'
  | 'settings'
  | 'texts'
  | 'study';

/**
 * Çalışma süresi: cihaz + belge + gün başına bir kayıt. Kayıt cihaz başına ayrı
 * olduğu için başka bir cihazın yedeği birleştirilince süreler birbirinin üzerine yazılmaz.
 */
export interface StudyLog {
  /** `${deviceId}|${docId}|${day}` */
  id: string;
  deviceId: string;
  docId: ID;
  /** Yerel tarih, YYYY-MM-DD */
  day: string;
  seconds: number;
  updatedAt: number;
}

export const emptyPageState = (docId: ID): PageState => ({
  docId,
  local: {},
  form: {},
  scrollY: 0,
  updatedAt: 0,
});
