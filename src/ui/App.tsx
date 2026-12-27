import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { migrateFormAutosaveDefault } from '../services/documents';
import { isNativeApp } from '../platform/files';
import { getStorage, openLibrary } from '../storage';
import { AutoBackupScheduler } from '../backup/autoBackup';
import { backToLibrary, useRoute } from './router';
import { AppCtx } from './context';
import { useSearchSync } from './hooks/useSearch';
import { useSetting } from './hooks/useLive';
import { DialogProvider, ToastProvider, useToast } from './components/ui';
import { LibraryPage } from './pages/LibraryPage';
import { ViewerPage } from './pages/ViewerPage';
import { SettingsPage } from './pages/SettingsPage';
import { StatsPage } from './pages/StatsPage';
import { SearchPalette } from './components/SearchPalette';
import { ImportDialog } from './components/ImportDialog';
import { Icon } from './components/Icon';


export type ThemePref = 'system' | 'light' | 'dark';

interface RafDesktop {
  onOpenFiles(cb: (files: Array<{ name: string; data: Uint8Array }>) => void): () => void;
}

export function applyTheme(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  try {
    localStorage.setItem('raf-theme', pref);
  } catch {
    /* yok say */
  }
}

export const autoBackup = new AutoBackupScheduler(getStorage, () => undefined);


export function App() {
  return (
    <ToastProvider>
      <DialogProvider>
        <LibraryGate />
      </DialogProvider>
    </ToastProvider>
  );
}

/** Kitaplığı açar; eski sürümde hesaba kaydedilmiş belgeler varsa önce bu kitaplığa kopyalanır. */
function LibraryGate() {
  const [ready, setReady] = useState(false);
  const toast = useToast();
  useEffect(() => {
    let alive = true;
    void openLibrary()
      .then((r) => {
        if (!alive) return;
        if (r.added) toast(`${r.added} belge bu cihazdaki kitaplığınıza aktarıldı`, 'success');
        if (r.failed.length) toast('Eski kitaplığınız aktarılamadı. Belgeleriniz silinmedi; uygulamayı kapatıp yeniden açın.', 'error');
      })
      .catch((e) => console.error(e))
      .finally(() => {
        if (!alive) return;
        void autoBackup.start();
        setReady(true);
      });
    return () => {
      alive = false;
    };
  }, [toast]);
  if (!ready) {
    return <div className="flex h-full items-center justify-center text-sm text-ink-soft dark:text-cream-soft">Raf açılıyor…</div>;
  }
  return <Shell />;
}

function Shell() {
  const route = useRoute();
  const [searchOpen, setSearchOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importFiles, setImportFiles] = useState<File[] | null>(null);
  const [importAutoOpen, setImportAutoOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const [theme] = useSetting<ThemePref>('theme', (localStorage.getItem('raf-theme') as ThemePref) || 'system');
  const toast = useToast();
  useSearchSync();

  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyTheme('system');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [theme]);

  // İlk açılışta kalıcı depolama iste
  useEffect(() => {
    void migrateFormAutosaveDefault();
    (async () => {
      const st = getStorage();
      if (await st.getSetting('persistAsked')) return;
      await st.setSetting('persistAsked', true);
      // Paketlenmiş uygulamalarda (Windows .exe / Android .apk) veriler uygulamaya özeldir ve
      // tarayıcı tarafından temizlenmez: uyarı gösterme.
      if (location.protocol === 'app:' || isNativeApp()) {
        await st.setSetting('persistResult', 'granted');
        await st.setSetting('persistBannerSeen', true);
        return;
      }
      let result: 'granted' | 'denied' | 'unsupported' = 'unsupported';
      if (navigator.storage?.persist) {
        try {
          result = (await navigator.storage.persisted()) || (await navigator.storage.persist()) ? 'granted' : 'denied';
        } catch {
          result = 'denied';
        }
      }
      await st.setSetting('persistResult', result);
    })();
  }, []);

  const currentFolderId = route.name === 'library' && route.view === 'folder' ? route.id : null;

  const actions = useMemo(
    () => ({
      openImport: (files?: File[], opts?: { autoOpen?: boolean }) => {
        setImportFiles(files ?? null);
        setImportAutoOpen(!!opts?.autoOpen);
        setImportOpen(true);
      },
      openSearch: () => setSearchOpen(true),
      currentFolderId,
    }),
    [currentFolderId],
  );

  // Klavye kısayolları
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setSearchOpen((o) => !o);
      } else if (mod && (e.key === 'o' || e.key === 'O')) {
        e.preventDefault();
        actions.openImport();
      } else if (e.key === 'Escape' && !e.defaultPrevented) {
        const t = e.target as HTMLElement;
        if (searchOpen || importOpen || document.querySelector('[role="dialog"]')) return;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
        if (route.name !== 'library') backToLibrary();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, route, searchOpen, importOpen]);

  // Pencereye dosya sürükle-bırak
  const onDragEnter = useCallback((e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    dragDepth.current++;
    setDragging(true);
  }, []);
  const onDragLeave = useCallback(() => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (!dragDepth.current) setDragging(false);
  }, []);

  // PWA "dosya ile aç" (file_handlers)
  useEffect(() => {
    const lq = (window as any).launchQueue;
    if (!lq?.setConsumer) return;
    lq.setConsumer(async (params: { files: FileSystemFileHandle[] }) => {
      if (!params.files?.length) return;
      const files = await Promise.all(params.files.map((h) => h.getFile()));
      actions.openImport(files, { autoOpen: true });
    });
  }, [actions]);

  // Windows: çift tıklanan / "Birlikte aç → Raf" ile açılan dosyalar
  useEffect(() => {
    const desk = (window as unknown as { rafDesktop?: RafDesktop }).rafDesktop;
    if (!desk) return;
    return desk.onOpenFiles((list) => {
      const files = list.map((f) => new File([f.data as BlobPart], f.name, { type: /\.zip$/i.test(f.name) ? 'application/zip' : 'text/html' }));
      if (files.length) actions.openImport(files, { autoOpen: true });
    });
  }, [actions]);

  useEffect(() => {
    const onErr = (e: PromiseRejectionEvent) => {
      if (e.reason?.name === 'QuotaExceededError') toast('Depolama alanı doldu! Ayarlar › Depolama bölümünden yer açın.', 'error');
    };
    window.addEventListener('unhandledrejection', onErr);
    return () => window.removeEventListener('unhandledrejection', onErr);
  }, [toast]);

  return (
    <AppCtx.Provider value={actions}>
      <div
        className="h-full"
        onDragEnter={onDragEnter}
        onDragLeave={onDragLeave}
        onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
        onDrop={(e) => {
          dragDepth.current = 0;
          setDragging(false);
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          actions.openImport(Array.from(e.dataTransfer.files));
        }}
      >
        {route.name === 'library' && <LibraryPage route={route} />}
        {route.name === 'doc' && <ViewerPage key={route.id} id={route.id} />}
        {route.name === 'settings' && <SettingsPage />}
        {route.name === 'stats' && <StatsPage />}

        {dragging && !importOpen && (
          <div className="pointer-events-none fixed inset-0 z-[45] flex items-center justify-center bg-wood/15 p-6 backdrop-blur-[1px] dark:bg-amber/10">
            <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-wood bg-paper/95 px-10 py-8 text-center shadow-xl dark:border-amber dark:bg-night-2/95">
              <Icon name="upload" size={32} className="mb-2 text-wood dark:text-amber" />
              <p className="font-serif text-xl font-semibold">Rafa koymak için bırakın</p>
              <p className="text-sm text-ink-soft dark:text-cream-soft">.html, .htm, .zip</p>
            </div>
          </div>
        )}
      </div>
      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} initialFiles={importFiles} folderId={currentFolderId} autoOpen={importAutoOpen} />
    </AppCtx.Provider>
  );
}
