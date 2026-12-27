import { useEffect, useState, type ReactNode } from 'react';
import { getStorage } from '../../storage';
import { formatBytes, formatDate, relativeTime } from '../../core/util';
import { findUnusedAssets } from '../../services/documents';
import { downloadBackup, restoreBackup } from '../../services/backupActions';
import {
  DEFAULT_AUTO_BACKUP,
  KEEP_BACKUPS,
  dirPermission,
  fsAccessSupported,
  pickBackupDir,
  type AutoBackupConfig,
  type AutoBackupLog,
} from '../../backup/autoBackup';
import { BackupFormatError } from '../../backup/zipBackup';
import { pickFiles } from '../../platform/files';
import { isIOS, isSafari, isStandalone, modKey } from '../../platform/env';
import { backToLibrary, navigate } from '../router';
import { useLive, useSetting } from '../hooks/useLive';
import { autoBackup, type ThemePref } from '../App';
import { Icon, type IconName } from '../components/Icon';
import { Kbd, Modal, Toggle, useDialogs, useToast } from '../components/ui';

function Section({ title, icon, children, testId }: { title: string; icon: IconName; children: ReactNode; testId?: string }) {
  return (
    <section className="panel p-5" data-testid={testId}>
      <h2 className="mb-4 flex items-center gap-2 font-serif text-lg font-semibold">
        <Icon name={icon} size={18} className="text-wood dark:text-amber" /> {title}
      </h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export function SettingsPage() {
  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-ink/10 px-2 dark:border-white/10">
        <button className="btn-ghost !px-2" onClick={backToLibrary} aria-label="Kitaplığa dön">
          <Icon name="back" /> <span className="hidden sm:inline">Kitaplık</span>
        </button>
        <h1 className="font-serif text-lg font-semibold">Ayarlar</h1>
      </header>
      <div className="scroll-thin flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-5 px-4 py-6">
          <AppearanceSection />
          <BackupSection />
          <StorageSection />
          <InstallSection />
          <ShortcutsSection />
          <DangerSection />
          <p className="pb-6 text-center text-xs text-ink-soft dark:text-cream-soft">
            Raf · local-first kişisel HTML kütüphanesi · Tüm veriler yalnızca bu cihazda (IndexedDB) saklanır; hiçbir sunucuya gönderilmez.
          </p>
        </div>
      </div>
    </div>
  );
}

function AppearanceSection() {
  const [theme, setTheme] = useSetting<ThemePref>('theme', (localStorage.getItem('raf-theme') as ThemePref) || 'system');
  return (
    <Section title="Görünüm" icon="palette">
      <div className="flex gap-2">
        {(
          [
            ['system', 'Sistem', 'settings'],
            ['light', 'Açık', 'sun'],
            ['dark', 'Koyu', 'moon'],
          ] as const
        ).map(([k, l, i]) => (
          <button key={k} onClick={() => setTheme(k)} data-testid={`theme-${k}`} className={`btn-outline flex-1 !py-2 ${theme === k ? '!border-wood !bg-wood/10 dark:!border-amber dark:!bg-amber/10' : ''}`}>
            <Icon name={i} size={16} /> {l}
          </button>
        ))}
      </div>
    </Section>
  );
}

function BackupSection() {
  const toast = useToast();
  const { confirm } = useDialogs();
  const [busy, setBusy] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [lastManual] = useSetting<number | null>('lastManualBackupAt', null);
  const cfg = { ...DEFAULT_AUTO_BACKUP, ...(useLive(() => getStorage().getSetting<AutoBackupConfig>('autoBackup'), [], ['settings']) ?? {}) };
  const log = useLive(() => getStorage().getSetting<AutoBackupLog>('autoBackupLog'), [], ['settings']);
  const dir = useLive(() => getStorage().getSetting<FileSystemDirectoryHandle>('autoBackupDir'), [], ['settings']);
  const [perm, setPerm] = useState<PermissionState | null>(null);
  const supported = fsAccessSupported();

  useEffect(() => {
    if (dir) dirPermission(dir as any).then(setPerm);
  }, [dir]);

  const setCfg = async (patch: Partial<AutoBackupConfig>) => {
    await getStorage().setSetting('autoBackup', { ...cfg, ...patch });
    await autoBackup.start();
  };

  return (
    <Section title="Yedekleme" icon="save" testId="backup-section">
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="btn-primary"
          disabled={busy}
          data-testid="backup-download"
          onClick={async () => {
            setBusy(true);
            try {
              await downloadBackup();
              toast('Tam yedek indirildi', 'success');
            } catch (e) {
              toast('Yedek alınamadı: ' + e, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          <Icon name="download" size={16} /> Tam yedeği indir (.zip)
        </button>
        <button
          className="btn-outline"
          data-testid="backup-restore"
          onClick={async () => {
            const [f] = await pickFiles('.zip,application/zip', false);
            if (f) setRestoreFile(f);
          }}
        >
          <Icon name="upload" size={16} /> Yedekten geri yükle
        </button>
        <input
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          data-testid="backup-restore-input"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) setRestoreFile(f);
            e.target.value = '';
          }}
        />
      </div>
      <p className="text-xs text-ink-soft dark:text-cream-soft">
        Yedek; tüm belgeleri, sürümleri, sayfa durumlarını, notları, klasörleri ve indirilen kaynakları içerir. Son manuel yedek: {lastManual ? relativeTime(lastManual) : 'hiç'}.
      </p>

      <div className="border-t border-ink/10 pt-4 dark:border-white/10">
        <h3 className="mb-2 font-semibold">Otomatik yedek</h3>
        {!supported ? (
          <p className="text-sm text-ink-soft dark:text-cream-soft">
            Bu tarayıcı bir klasöre otomatik yazmayı (File System Access API) desteklemiyor. Chrome, Edge gibi Chromium tabanlı bir tarayıcı kullanabilir ya da haftalık
            hatırlatıcıyla manuel yedek alabilirsiniz.
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-soft dark:text-cream-soft">Klasör:</span>
              <b>{dir ? dir.name : 'seçilmedi'}</b>
              {dir && perm && perm !== 'granted' && <span className="chip !bg-amber-100 !text-amber-900">izin gerekli</span>}
              <button
                className="btn-outline !py-1 text-xs"
                onClick={async () => {
                  try {
                    const h = await pickBackupDir(getStorage());
                    setPerm(await dirPermission(h as any, true));
                    if (!cfg.enabled) await setCfg({ enabled: true });
                    else await autoBackup.start();
                  } catch {
                    /* kullanıcı vazgeçti */
                  }
                }}
              >
                {dir ? 'Değiştir' : 'Klasör seç'}
              </button>
              {dir && perm !== 'granted' && (
                <button className="btn-outline !py-1 text-xs" onClick={async () => setPerm(await dirPermission(dir as any, true))}>
                  İzni ver
                </button>
              )}
            </div>
            <Toggle checked={cfg.enabled} onChange={(v) => setCfg({ enabled: v })} label="Otomatik yedeği etkinleştir" />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <select className="input !w-auto" value={cfg.mode} onChange={(e) => setCfg({ mode: e.target.value as AutoBackupConfig['mode'] })} disabled={!cfg.enabled}>
                <option value="onChange">Her değişiklikten sonra (1 dk bekleyerek)</option>
                <option value="interval">Belirli aralıklarla</option>
              </select>
              {cfg.mode === 'interval' && (
                <label className="flex items-center gap-2">
                  her
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    className="input !w-20"
                    value={cfg.intervalMinutes}
                    onChange={(e) => setCfg({ intervalMinutes: Math.max(1, Number(e.target.value) || 30) })}
                    disabled={!cfg.enabled}
                  />
                  dakikada bir
                </label>
              )}
              <button
                className="btn-ghost !py-1 text-xs"
                disabled={!dir}
                onClick={async () => {
                  const l = await autoBackup.run(true);
                  toast(l.lastError ? 'Yedek yazılamadı: ' + l.lastError : `Yedek yazıldı: ${l.lastFile}`, l.lastError ? 'error' : 'success');
                }}
              >
                Şimdi yedekle
              </button>
            </div>
            <p className="text-xs text-ink-soft dark:text-cream-soft">
              Klasörde en yeni {KEEP_BACKUPS} yedek tutulur, eskiler silinir.{' '}
              {log?.lastAt && (log.lastError ? <span className="text-red-600">Son deneme başarısız: {log.lastError}</span> : <>Son otomatik yedek: {formatDate(log.lastAt)} ({log.lastFile}).</>)}
            </p>
          </div>
        )}
      </div>

      <RestoreDialog
        file={restoreFile}
        onClose={() => setRestoreFile(null)}
        onRestore={async (mode) => {
          if (mode === 'replace' && !(await confirm({ title: 'Mevcut veriler silinsin mi?', message: 'Üzerine yazma, kitaplıktaki tüm mevcut belgeleri silip yedektekilerle değiştirir.', confirmLabel: 'Üzerine yaz', danger: true })))
            return;
          try {
            const n = await restoreBackup(restoreFile!, mode);
            toast(`${n} belge geri yüklendi`, 'success');
            setRestoreFile(null);
            navigate('#/');
          } catch (e) {
            toast(e instanceof BackupFormatError ? e.message : 'Geri yüklenemedi: ' + e, 'error');
          }
        }}
      />
    </Section>
  );
}

function RestoreDialog({ file, onClose, onRestore }: { file: File | null; onClose: () => void; onRestore: (m: 'merge' | 'replace') => void }) {
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  return (
    <Modal
      open={!!file}
      onClose={onClose}
      title="Yedekten geri yükle"
      size="sm"
      testId="restore-dialog"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Vazgeç
          </button>
          <button className={mode === 'replace' ? 'btn-danger' : 'btn-primary'} onClick={() => onRestore(mode)} data-testid="restore-confirm">
            Geri yükle
          </button>
        </>
      }
    >
      <p className="mb-3 text-sm">
        <b>{file?.name}</b> ({formatBytes(file?.size ?? 0)})
      </p>
      <div className="space-y-2">
        <label className="panel flex cursor-pointer gap-3 p-3">
          <input type="radio" name="mode" checked={mode === 'merge'} onChange={() => setMode('merge')} data-testid="restore-merge" />
          <span>
            <b className="block text-sm">Birleştir</b>
            <span className="text-xs text-ink-soft dark:text-cream-soft">Mevcut belgeler kalır; yedekteki eksikler eklenir, ikisinde de olanlarda daha yenisi tutulur.</span>
          </span>
        </label>
        <label className="panel flex cursor-pointer gap-3 p-3">
          <input type="radio" name="mode" checked={mode === 'replace'} onChange={() => setMode('replace')} data-testid="restore-replace" />
          <span>
            <b className="block text-sm">Üzerine yaz</b>
            <span className="text-xs text-ink-soft dark:text-cream-soft">Kitaplık tamamen yedekteki hâline döner. Mevcut belgeler silinir.</span>
          </span>
        </label>
      </div>
    </Modal>
  );
}

function StorageSection() {
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [unused, setUnused] = useState<Array<{ hash: string; url: string; size: number }> | null>(null);
  const docs = useLive(() => getStorage().listDocuments(), [], ['documents']);
  const assets = useLive(() => getStorage().listAssetMeta(), [], ['assets']);
  const toast = useToast();
  const { confirm } = useDialogs();

  const refresh = async () => {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      setEst({ usage: e.usage ?? 0, quota: e.quota ?? 0 });
    }
    if (navigator.storage?.persisted) setPersisted(await navigator.storage.persisted());
  };
  useEffect(() => {
    void refresh();
  }, [docs, assets]);

  const biggest = [...(docs ?? [])].sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 5);
  const pct = est && est.quota ? Math.min(100, (est.usage / est.quota) * 100) : 0;
  const assetTotal = (assets ?? []).reduce((s, a) => s + (a.size || 0), 0);

  return (
    <Section title="Depolama" icon="state" testId="storage-section">
      {est ? (
        <div>
          <div className="mb-1 flex justify-between text-sm">
            <span>
              Kullanılan: <b>{formatBytes(est.usage)}</b>
            </span>
            <span className="text-ink-soft dark:text-cream-soft">Kalan: {formatBytes(Math.max(0, est.quota - est.usage))}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
            <div className="h-full rounded-full bg-wood dark:bg-amber" style={{ width: `${Math.max(pct, 0.5)}%` }} />
          </div>
          <p className="mt-1 text-xs text-ink-soft dark:text-cream-soft">
            {docs?.length ?? 0} belge · {assets?.length ?? 0} paylaşılan kaynak ({formatBytes(assetTotal)})
          </p>
        </div>
      ) : (
        <p className="text-sm text-ink-soft">Bu tarayıcı depolama tahmini vermiyor.</p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Kalıcı depolama:</span>
        {persisted === null ? (
          <span className="chip">bilinmiyor</span>
        ) : persisted ? (
          <span className="chip !bg-emerald-100 !text-emerald-800 dark:!bg-emerald-900/30 dark:!text-emerald-300">etkin</span>
        ) : (
          <>
            <span className="chip !bg-amber-100 !text-amber-900">etkin değil</span>
            <button
              className="btn-outline !py-1 text-xs"
              onClick={async () => {
                const ok = await navigator.storage?.persist?.();
                setPersisted(!!ok);
                toast(ok ? 'Kalıcı depolama etkinleştirildi' : 'Tarayıcı izni vermedi. Uygulamayı yüklemek genellikle yardımcı olur.', ok ? 'success' : 'warning');
              }}
            >
              Yeniden iste
            </button>
          </>
        )}
      </div>
      {biggest.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-sm font-semibold">En büyük belgeler</h3>
          <ul className="divide-y divide-ink/10 text-sm dark:divide-white/10">
            {biggest.map((d) => (
              <li key={d.id} className="flex items-center gap-2 py-1.5">
                <a className="min-w-0 flex-1 truncate hover:underline" href={`#/doc/${d.id}`}>
                  {d.title}
                </a>
                <span className="text-xs text-ink-soft dark:text-cream-soft">{formatBytes(d.sizeBytes)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-outline" onClick={async () => setUnused(await findUnusedAssets())} data-testid="find-unused">
          Kullanılmayan kaynakları bul
        </button>
        {unused && (
          <>
            <span className="text-sm">
              {unused.length} kaynak · {formatBytes(unused.reduce((s, a) => s + a.size, 0))}
            </span>
            {unused.length > 0 && (
              <button
                className="btn-danger !py-1 text-xs"
                onClick={async () => {
                  if (!(await confirm({ title: 'Kullanılmayan kaynaklar silinsin mi?', message: 'Hiçbir belgenin hiçbir sürümünde kullanılmayan kaynaklar kalıcı olarak silinir.', confirmLabel: 'Temizle', danger: true }))) return;
                  await getStorage().deleteAssets(unused.map((u) => u.hash));
                  toast(`${unused.length} kaynak silindi`, 'success');
                  setUnused(null);
                  void refresh();
                }}
              >
                Temizle
              </button>
            )}
          </>
        )}
      </div>
    </Section>
  );
}

function InstallSection() {
  const ios = isIOS() || isSafari();
  return (
    <Section title="Uygulama olarak yükle" icon="share">
      {isStandalone() ? (
        <p className="text-sm">Raf yüklü bir uygulama olarak çalışıyor. ✓</p>
      ) : ios ? (
        <div className="space-y-2 text-sm leading-relaxed">
          <p>
            <b>Safari / iOS:</b> Paylaş düğmesine dokunun ve <b>Ana Ekrana Ekle</b>'yi seçin.
          </p>
          <p className="text-ink-soft dark:text-cream-soft">
            Neden önemli? Safari, ana ekrana eklenmemiş web sitelerinin depoladığı verileri bir süre (≈7 gün) kullanılmadığında silebilir. Ana ekrana eklenen Raf bir
            uygulama gibi davranır ve bu sınırdan etkilenmez.
          </p>
        </div>
      ) : (
        <p className="text-sm leading-relaxed">
          Adres çubuğundaki <b>Yükle</b> simgesiyle Raf'ı bilgisayarınıza ya da telefonunuza uygulama olarak kurabilirsiniz. Kurulu uygulama internetsiz açılır, kalıcı
          depolama izni almak kolaylaşır ve .html dosyalarını doğrudan Raf ile açabilirsiniz.
        </p>
      )}
    </Section>
  );
}

function ShortcutsSection() {
  const m = modKey();
  const rows: Array<[ReactNode, string]> = [
    [<Kbd key="k">{m}+K</Kbd>, 'Ara'],
    [<Kbd key="o">{m}+O</Kbd>, 'İçe aktar'],
    [<Kbd key="e">Esc</Kbd>, 'Kitaplığa dön'],
  ];
  return (
    <Section title="Klavye kısayolları" icon="keyboard">
      <ul className="grid gap-2 text-sm sm:grid-cols-2">
        {rows.map(([k, l], i) => (
          <li key={i} className="flex items-center justify-between rounded-lg bg-ink/5 px-3 py-2 dark:bg-white/5">
            <span>{l}</span>
            {k}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function DangerSection() {
  const { confirm } = useDialogs();
  return (
    <Section title="Tehlikeli bölge" icon="warning">
      <p className="text-sm text-ink-soft dark:text-cream-soft">Tüm belgeleri, durumları, notları ve ayarları bu cihazdan kalıcı olarak siler. Önce yedek almanızı öneririz.</p>
      <button
        className="btn-danger"
        data-testid="wipe-all"
        onClick={async () => {
          if (!(await confirm({ title: 'Tüm veriler silinsin mi?', message: 'Bu işlem geri alınamaz. Yedeğiniz yoksa tüm belgeleriniz kaybolur.', confirmLabel: 'Hepsini sil', danger: true }))) return;
          await getStorage().clearAll();
          navigate('#/');
        }}
      >
        <Icon name="trash" size={16} /> Tüm verileri sil
      </button>
    </Section>
  );
}
