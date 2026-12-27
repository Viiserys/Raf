import { useCallback, useEffect, useRef, useState } from 'react';
import type { BridgeMessage } from '../../core/bridge/messages';
import type { DocumentRecord, PageState } from '../../core/types';
import { renderDocument } from '../../core/render';
import { randomToken, relativeTime } from '../../core/util';
import { getStorage } from '../../storage';
import { StateSession, type SaveStatus } from '../../services/stateSession';
import { markOpened, resetPageState, takeSnapshot } from '../../services/documents';
import { exportStandalone } from '../../services/exportDoc';
import { backToLibrary, navigate } from '../router';
import { useApp } from '../context';
import { useLive, useSetting } from '../hooks/useLive';
import { DocFrame, type DocFrameHandle } from '../components/DocFrame';
import { Icon } from '../components/Icon';
import { Menu, Modal, Toggle, useDialogs, useToast, type MenuItem } from '../components/ui';
import { NotesPanel, VersionsPanel } from '../components/panels';
import { SAMPLE_FILE_NAME, Tour } from '../components/Tour';
import { StudyTimer } from '../../services/studyTimer';

type Panel = 'notes' | 'versions' | null;

const UNSUPPORTED_TEXT: Record<string, string> = {
  indexedDB:
    'Bu sayfa IndexedDB kullanmaya çalıştı. Raf 1. sürümde sayfaların kendi IndexedDB verisini saklamıyor; bu veri kaydedilmeyecek.',
  cookie: 'Bu sayfa çerez (cookie) kullanmaya çalıştı. Çerezler yalnızca bu oturum boyunca bellekte tutulur, kaydedilmez.',
};

export function ViewerPage({ id }: { id: string }) {
  const doc = useLive(() => getStorage().getDocument(id), [id], ['documents']);
  const [html, setHtml] = useState<string | null>(null);
  const [token, setToken] = useState(() => randomToken());
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<string[]>([]);
  const [renderKey, setRenderKey] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  const [snapOpen, setSnapOpen] = useState(false);
  const session = useRef<StateSession | null>(null);
  const frameWrap = useRef<HTMLDivElement>(null);
  const frame = useRef<DocFrameHandle>(null);
  const { openSearch } = useApp();
  const toast = useToast();
  const { confirm } = useDialogs();
  const [tourDone, setTourDone] = useSetting('tourDone', false);
  const missingDoc = doc === undefined ? false : !doc;

  const versionId = doc?.currentVersionId;
  const formAutosave = doc?.formAutosave;

  // Belgeyi hazırla: sürüm + kayıtlı durum → köprülü son HTML
  useEffect(() => {
    if (!versionId) return;
    let alive = true;
    (async () => {
      const st = getStorage();
      if (session.current) await session.current.dispose();
      const [version, ps] = await Promise.all([st.getVersion(versionId), st.getPageState(id)]);
      if (!alive || !version) return;
      const newToken = randomToken();
      const s = new StateSession(st, id, ps, (x) => alive && setStatus(x));
      session.current = s;
      const out = await renderDocument(version.html, st, {
        bridge: {
          token: newToken,
          local: s.current.local,
          form: s.current.form,
          scrollY: s.current.scrollY,
          formAutosave: !!formAutosave,
        },
      });
      if (!alive) return;
      setToken(newToken);
      setHtml(out);
      setStatus('idle');
    })().catch((e) => {
      console.error(e);
      toast('Belge açılamadı: ' + (e instanceof Error ? e.message : e), 'error');
    });
    return () => {
      alive = false;
    };
  }, [id, versionId, formAutosave, renderKey, toast]);

  useEffect(() => {
    void markOpened(id);
    setNotice([]);
  }, [id]);

  // Çalışma süresi
  const timer = useRef<StudyTimer | null>(null);
  useEffect(() => {
    const t = new StudyTimer(id);
    timer.current = t;
    t.start();
    return () => {
      timer.current = null;
      void t.stop();
    };
  }, [id]);

  // Uygulamadan çıkarken/arka plana geçerken anında kaydet
  useEffect(() => {
    const flush = () => void session.current?.flush();
    const vis = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', vis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', vis);
      void session.current?.dispose();
      session.current = null;
    };
  }, []);

  const onMessage = useCallback(
    (msg: BridgeMessage) => {
      if (msg.type === 'raf:activity') {
        timer.current?.activity();
        return;
      }
      timer.current?.activity();
      if (session.current?.apply(msg)) return;
      if (msg.type === 'raf:unsupported') {
        setNotice((n) => (n.includes(msg.feature) ? n : [...n, msg.feature]));
      } else if (msg.type === 'raf:key') {
        if (msg.key === 'Escape') backToLibrary();
        else if (msg.key === 'k') openSearch();
      }
    },
    [openSearch],
  );

  const rerender = async () => {
    setRenderKey((k) => k + 1);
  };

  const fullscreen = () => {
    const el = frameWrap.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => toast('Tam ekran desteklenmiyor', 'warning'));
  };

  if (missingDoc) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="font-serif text-xl">Belge bulunamadı</p>
        <button className="btn-primary" onClick={() => navigate('#/')}>
          Kitaplığa dön
        </button>
      </div>
    );
  }

  const stateItems = (): MenuItem[] => [
    {
      label: 'Form alanlarını otomatik kaydet',
      checked: !!doc?.formAutosave,
      testId: 'toggle-form-autosave',
      onSelect: async () => {
        await session.current?.flush();
        await getStorage().updateDocument(id, { formAutosave: !doc?.formAutosave });
        toast(doc?.formAutosave ? 'Form otomatik kaydetme kapatıldı' : 'Form alanları artık otomatik kaydediliyor', 'success');
      },
    },
    { separator: true, label: '' },
    {
      label: 'Anlık kopya al',
      icon: 'camera',
      testId: 'take-snapshot',
      onSelect: async () => {
        await session.current?.flush();
        await takeSnapshot(id);
        toast('Durumun anlık kopyası alındı', 'success');
      },
    },
    { label: 'Kopyaya dön…', icon: 'history', onSelect: () => setSnapOpen(true), testId: 'open-snapshots' },
    { separator: true, label: '' },
    {
      label: 'Durumu sıfırla',
      icon: 'refresh',
      danger: true,
      testId: 'reset-state',
      onSelect: async () => {
        if (
          !(await confirm({
            title: 'Sayfa durumu sıfırlansın mı?',
            message: 'Bu sayfadaki tüm işaretlemeler, girdiler ve kayıtlı veriler silinir. Önce anlık kopya almak isteyebilirsiniz.',
            confirmLabel: 'Sıfırla',
            danger: true,
          }))
        )
          return;
        await session.current?.dispose();
        session.current = null;
        await resetPageState(id);
        rerender();
        toast('Durum sıfırlandı');
      },
    },
  ];

  const statusText =
    status === 'saving' ? 'Kaydediliyor…' : status === 'saved' ? 'Kaydedildi ✓' : status === 'error' ? 'Kaydedilemedi!' : '';

  const moreItems = (): MenuItem[] => [
    { label: 'Notlar', icon: 'notes', onSelect: () => setPanel('notes') },
    { label: 'Sürümler', icon: 'history', onSelect: () => setPanel('versions') },
    { label: 'Dışa aktar', icon: 'download', onSelect: () => setExportOpen(true) },
    { label: 'Tam ekran', icon: 'maximize', onSelect: fullscreen },
  ];

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-ink/10 bg-paper/95 px-2 backdrop-blur dark:border-white/10 dark:bg-night-2/95">
        <button className="btn-ghost !px-2" onClick={backToLibrary} aria-label="Kitaplığa dön" data-testid="back">
          <Icon name="back" />
          <span className="hidden sm:inline">Kitaplık</span>
        </button>
        <div className="mx-1 flex min-w-0 flex-1 items-center gap-2">
          <span className="text-lg leading-none">{doc?.emoji ?? '📄'}</span>
          <h1 className="truncate font-serif text-[15px] font-semibold" data-testid="doc-title">
            {doc?.title}
          </h1>
          {doc && !doc.offlineReady && (
            <span className="chip hidden !bg-amber-100 !text-amber-900 sm:inline-flex dark:!bg-amber-900/30 dark:!text-amber-200" title={doc.missingAssets.join('\n')}>
              <Icon name="online" size={12} /> internet gerekli
            </span>
          )}
          <span
            className={`ml-1 shrink-0 text-xs ${status === 'error' ? 'text-red-600' : 'text-ink-soft dark:text-cream-soft'}`}
            data-testid="save-status"
            aria-live="polite"
          >
            {statusText}
          </span>
        </div>
        <div className="hidden items-center gap-0.5 md:flex">
          <button className={`icon-btn ${panel === 'notes' ? '!bg-ink/10 dark:!bg-white/10' : ''}`} title="Notlar" aria-label="Notlar" data-testid="btn-notes" onClick={() => setPanel((p) => (p === 'notes' ? null : 'notes'))}>
            <Icon name="notes" />
          </button>
          <button className={`icon-btn ${panel === 'versions' ? '!bg-ink/10 dark:!bg-white/10' : ''}`} title="Sürümler" aria-label="Sürümler" data-testid="btn-versions" onClick={() => setPanel((p) => (p === 'versions' ? null : 'versions'))}>
            <Icon name="history" />
          </button>
        </div>
        <Menu
          label="Durum"
          testId="state-menu"
          items={stateItems}
          trigger={(p) => (
            <button {...p} className="icon-btn" title="Durum" aria-label="Durum menüsü" data-testid="btn-state">
              <Icon name="state" />
            </button>
          )}
        />
        <div className="hidden items-center gap-0.5 md:flex">
          <button className="icon-btn" title="Dışa aktar" aria-label="Dışa aktar" data-testid="btn-export" onClick={() => setExportOpen(true)}>
            <Icon name="download" />
          </button>
          <button className="icon-btn" title="Tam ekran" aria-label="Tam ekran" onClick={fullscreen}>
            <Icon name="maximize" />
          </button>
        </div>
        <div className="md:hidden">
          <Menu
            items={moreItems}
            trigger={(p) => (
              <button {...p} className="icon-btn" aria-label="Diğer">
                <Icon name="more" />
              </button>
            )}
          />
        </div>
      </header>

      {notice.length > 0 && (
        <div className="flex items-start gap-2 border-b border-amber-300/50 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-700/40 dark:bg-amber-900/20 dark:text-amber-100" data-testid="unsupported-notice">
          <Icon name="info" className="mt-0.5 shrink-0" size={16} />
          <div className="flex-1">{notice.map((f) => <p key={f}>{UNSUPPORTED_TEXT[f]}</p>)}</div>
          <button className="icon-btn !h-6 !w-6" aria-label="Kapat" onClick={() => setNotice([])}>
            <Icon name="x" size={14} />
          </button>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        <div ref={frameWrap} className="relative min-w-0 flex-1 bg-white">
          {html === null && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-ink-soft">Açılıyor…</div>
          )}
          <DocFrame ref={frame} html={html} token={token} onMessage={onMessage} title={doc?.title} />
        </div>
        {panel === 'notes' && <NotesPanel docId={id} onClose={() => setPanel(null)} />}
        {panel === 'versions' && doc && <VersionsPanel doc={doc} onClose={() => setPanel(null)} onRestored={() => undefined} />}
        {doc?.fileName === SAMPLE_FILE_NAME && !tourDone && <Tour onDone={() => setTourDone(true)} />}
      </div>

      {doc && <ExportDialog doc={doc} open={exportOpen} onClose={() => setExportOpen(false)} beforeExport={() => session.current?.flush()} />}
      {doc && (
        <SnapshotsDialog
          doc={doc}
          open={snapOpen}
          onClose={() => setSnapOpen(false)}
          onApply={async (data) => {
            await session.current?.dispose();
            session.current = null;
            await getStorage().putPageState({ docId: id, ...data, updatedAt: Date.now() });
            setSnapOpen(false);
            rerender();
            toast('Durum kopyadan geri yüklendi', 'success');
          }}
        />
      )}
    </div>
  );
}

function ExportDialog({ doc, open, onClose, beforeExport }: { doc: DocumentRecord; open: boolean; onClose: () => void; beforeExport: () => Promise<void> | void }) {
  const [withState, setWithState] = useState(true);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Dışa aktar"
      size="sm"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Vazgeç
          </button>
          <button
            className="btn-primary"
            disabled={busy}
            data-testid="export-confirm"
            onClick={async () => {
              setBusy(true);
              try {
                await beforeExport();
                await exportStandalone(doc.id, withState);
                onClose();
              } catch (e) {
                toast('Dışa aktarılamadı: ' + (e instanceof Error ? e.message : e), 'error');
              } finally {
                setBusy(false);
              }
            }}
          >
            <Icon name="download" size={16} /> .html indir
          </button>
        </>
      }
    >
      <p className="mb-4 text-sm text-ink-soft dark:text-cream-soft">
        Belge, tüm kaynakları içine gömülü tek bir <b>.html</b> dosyası olarak indirilir; her tarayıcıda internetsiz açılır.
      </p>
      <Toggle checked={withState} onChange={setWithState} label="Mevcut durumu da göm (kaldığım yerden açılsın)" testId="export-with-state" />
      <p className="mt-2 text-xs text-ink-soft dark:text-cream-soft">
        Açıksa dosya ilk açıldığında sayfanın localStorage'ı kayıtlı verinizle doldurulur.
      </p>
    </Modal>
  );
}

function SnapshotsDialog({
  doc,
  open,
  onClose,
  onApply,
}: {
  doc: DocumentRecord;
  open: boolean;
  onClose: () => void;
  onApply: (data: Pick<PageState, 'local' | 'form' | 'scrollY'>) => void;
}) {
  const snaps = useLive(() => getStorage().listSnapshots(doc.id), [doc.id], ['stateSnapshots']);
  const { confirm } = useDialogs();
  return (
    <Modal open={open} onClose={onClose} title="Durum kopyaları" size="md" testId="snapshots-dialog">
      {!snaps?.length ? (
        <p className="text-sm text-ink-soft dark:text-cream-soft">
          Henüz anlık kopya yok. Durum menüsünden <b>Anlık kopya al</b> ile sayfanın o anki durumunu saklayabilirsiniz.
        </p>
      ) : (
        <ul className="space-y-2">
          {snaps.map((s) => (
            <li key={s.id} className="panel flex items-center gap-3 p-3" data-testid="snapshot-item">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{s.label}</div>
                <div className="text-xs text-ink-soft dark:text-cream-soft">
                  {relativeTime(s.createdAt)} · {Object.keys(s.data.local).length} kayıt, {Object.keys(s.data.form).length} form alanı
                </div>
              </div>
              <button
                className="btn-outline !py-1 text-xs"
                onClick={async () => {
                  if (await confirm({ title: 'Bu kopyaya dönülsün mü?', message: 'Sayfanın şu anki durumu bu kopyayla değiştirilir.', confirmLabel: 'Kopyaya dön' }))
                    onApply(s.data);
                }}
              >
                Kopyaya dön
              </button>
              <button className="icon-btn" aria-label="Kopyayı sil" onClick={() => getStorage().deleteSnapshot(s.id)}>
                <Icon name="trash" size={16} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
