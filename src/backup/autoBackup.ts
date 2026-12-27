import type { StorageAdapter } from '../storage/StorageAdapter';
import type { TableName } from '../core/types';
import { backupFileName, buildBackupZip } from './zipBackup';

export const KEEP_BACKUPS = 10;

export type AutoBackupMode = 'onChange' | 'interval';

export interface AutoBackupConfig {
  enabled: boolean;
  mode: AutoBackupMode;
  intervalMinutes: number;
}

export const DEFAULT_AUTO_BACKUP: AutoBackupConfig = { enabled: false, mode: 'onChange', intervalMinutes: 30 };

export interface AutoBackupLog {
  lastAt: number | null;
  lastFile: string | null;
  lastError: string | null;
}

export const fsAccessSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: 'readwrite' }) => Promise<PermissionState>;
  values?: () => AsyncIterable<FileSystemHandle>;
};

export async function pickBackupDir(storage: StorageAdapter): Promise<FileSystemDirectoryHandle> {
  const handle = await (window as any).showDirectoryPicker({ id: 'raf-yedek', mode: 'readwrite' });
  await storage.setSetting('autoBackupDir', handle);
  return handle;
}

export async function dirPermission(handle: DirHandle, request = false): Promise<PermissionState> {
  if (!handle.queryPermission) return 'granted';
  let p = await handle.queryPermission({ mode: 'readwrite' });
  if (p !== 'granted' && request && handle.requestPermission) p = await handle.requestPermission({ mode: 'readwrite' });
  return p;
}

/** Klasöre yedek yazar ve en yeni KEEP_BACKUPS dışındakileri siler. */
export async function writeBackupToDir(storage: StorageAdapter, handle: DirHandle): Promise<string> {
  const name = backupFileName();
  const blob = await buildBackupZip(storage);
  const fh = await handle.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
  // Rotasyon
  const names: string[] = [];
  if (handle.values) {
    for await (const entry of handle.values()) {
      if (entry.kind === 'file' && /^raf-yedek-\d{8}-\d{6}\.zip$/.test(entry.name)) names.push(entry.name);
    }
  }
  names.sort();
  for (const old of names.slice(0, Math.max(0, names.length - KEEP_BACKUPS))) {
    await handle.removeEntry(old).catch(() => undefined);
  }
  return name;
}

/** Değişikliklerde (debounce) ya da belirli aralıklarla otomatik yedek alan zamanlayıcı. */
export class AutoBackupScheduler {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private unsub: (() => void) | null = null;
  private dirty = false;
  private running = false;

  constructor(
    private getStorage: () => StorageAdapter,
    private onLog: (log: AutoBackupLog) => void,
    private debounceMs = 60_000,
  ) {}

  private get storage() {
    return this.getStorage();
  }

  async start() {
    this.stop();
    const cfg = { ...DEFAULT_AUTO_BACKUP, ...((await this.storage.getSetting<AutoBackupConfig>('autoBackup')) ?? {}) };
    const handle = await this.storage.getSetting<DirHandle>('autoBackupDir');
    if (!cfg.enabled || !handle || !fsAccessSupported()) return;
    const ignore: TableName[] = ['settings', 'texts'];
    this.unsub = this.storage.subscribe((tables) => {
      if (Array.from(tables).every((t) => ignore.includes(t))) return;
      this.dirty = true;
      if (cfg.mode === 'onChange') {
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => this.run(), this.debounceMs);
      }
    });
    if (cfg.mode === 'interval') {
      this.interval = setInterval(() => this.dirty && this.run(), Math.max(1, cfg.intervalMinutes) * 60_000);
    }
  }

  stop() {
    this.unsub?.();
    this.unsub = null;
    if (this.timer) clearTimeout(this.timer);
    if (this.interval) clearInterval(this.interval);
    this.timer = this.interval = null;
  }

  async run(force = false): Promise<AutoBackupLog> {
    if (this.running) return this.storage.getSetting<AutoBackupLog>('autoBackupLog') as Promise<AutoBackupLog>;
    this.running = true;
    const log: AutoBackupLog = { lastAt: Date.now(), lastFile: null, lastError: null };
    try {
      const handle = await this.storage.getSetting<DirHandle>('autoBackupDir');
      if (!handle) throw new Error('Yedek klasörü seçilmedi.');
      const perm = await dirPermission(handle, force);
      if (perm !== 'granted') throw new Error('Klasör izni gerekiyor — Ayarlar › Yedekleme bölümünden izni yenileyin.');
      log.lastFile = await writeBackupToDir(this.storage, handle);
      this.dirty = false;
    } catch (e) {
      log.lastError = e instanceof Error ? e.message : String(e);
    } finally {
      this.running = false;
    }
    await this.storage.setSetting('autoBackupLog', log);
    this.onLog(log);
    return log;
  }
}
