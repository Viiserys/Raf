import Dexie from 'dexie';
import { DexieAdapter, RafDB } from './dexie/DexieAdapter';

/**
 * 0.1 sürümünde hesapla giriş yapılınca belgeler hesaba özel "raf-u-<kullanıcı>" veritabanında tutulurdu.
 * Hesap özelliği kaldırıldı: bu kitaplıklar açılışta bir kez yerel "raf" kitaplığına kopyalanır.
 * Eski veritabanları SİLİNMEZ; kopyalama yarıda kalırsa bir sonraki açılışta yeniden denenir.
 */
const LEGACY = /^raf-u-/;
const DONE_KEY = 'mergedAccountLibraries';

export interface LegacyMergeResult {
  /** Yerel kitaplığa yeni eklenen belge sayısı. */
  added: number;
  /** Kopyalanamayan eski kitaplıklar (verileri yerinde duruyor). */
  failed: string[];
}

async function legacyNames(): Promise<string[]> {
  const names = new Set<string>();
  try {
    for (const n of await Dexie.getDatabaseNames()) if (LEGACY.test(n)) names.add(n);
  } catch {
    /* tarayıcı veritabanlarını listeleyemiyor: aşağıdaki oturum kaydına bakılır */
  }
  try {
    for (const key of Object.keys(localStorage)) {
      if (!/^sb-.+-auth-token$/.test(key)) continue;
      const id = JSON.parse(localStorage.getItem(key) ?? 'null')?.user?.id;
      if (id && (await Dexie.exists(`raf-u-${id}`))) names.add(`raf-u-${id}`);
    }
  } catch {
    /* oturum kaydı okunamadı */
  }
  return Array.from(names);
}

async function mergeOne(target: DexieAdapter, name: string): Promise<number> {
  const old = new DexieAdapter(new RafDB(name));
  try {
    const dump = await old.exportAll();
    dump.settings = dump.settings.filter((s) => s.key !== 'syncCursor');
    const before = new Set((await target.listDocuments()).map((d) => d.id));
    await target.importAll(dump, 'merge');
    // Tamamlandı saymadan önce her belgenin ve sürümlerinin gerçekten kopyalandığını doğrula
    const after = new Set((await target.listDocuments()).map((d) => d.id));
    if (dump.documents.some((d) => !after.has(d.id))) throw new Error('eksik belge');
    for (const v of dump.versions) if (!(await target.getVersion(v.id))) throw new Error('eksik sürüm');
    return dump.documents.filter((d) => !before.has(d.id)).length;
  } finally {
    old.db.close();
  }
}

export async function mergeAccountLibraries(target: DexieAdapter): Promise<LegacyMergeResult> {
  const done = (await target.getSetting<string[]>(DONE_KEY)) ?? [];
  const result: LegacyMergeResult = { added: 0, failed: [] };
  for (const name of await legacyNames()) {
    if (done.includes(name)) continue;
    try {
      result.added += await mergeOne(target, name);
      done.push(name);
      await target.setSetting(DONE_KEY, done);
    } catch (e) {
      console.error('Eski kitaplık kopyalanamadı:', name, e);
      result.failed.push(name);
    }
  }
  if (!result.failed.length) clearOldSession();
  return result;
}

/** Artık kullanılmayan oturum anahtarlarını kaldırır (kitaplık verisine dokunmaz). */
function clearOldSession() {
  try {
    for (const key of Object.keys(localStorage)) if (/^sb-.+-auth-token/.test(key) || key === 'raf-sync-config') localStorage.removeItem(key);
  } catch {
    /* yok say */
  }
}
