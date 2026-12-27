import { useEffect, useRef, useState } from 'react';
import {
  UrlImportError,
  commitImport,
  prepareImport,
  sourceFromPaste,
  sourceFromUrl,
  sourcesFromFiles,
  type ImportSource,
  type PreparedImport,
} from '../../services/importer';
import { navigate } from '../router';
import { pickFiles } from '../../platform/files';
import { getStorage } from '../../storage';
import { Icon } from './Icon';
import { Modal, useToast } from './ui';

type Tab = 'file' | 'paste' | 'url';

interface Job {
  key: number;
  name: string;
  phase: 'snapshot' | 'ask' | 'saving' | 'done' | 'error';
  progress?: { done: number; total: number };
  prepared?: PreparedImport;
  docId?: string;
  error?: string;
  hint?: string;
  resolve?: (d: 'version' | 'separate' | 'skip' | 'open') => void;
  /** Zaten rafta olan (aynı içerik) belge açıldı. */
  existing?: boolean;
}

export function ImportDialog({
  open,
  onClose,
  initialFiles,
  folderId,
  autoOpen = false,
}: {
  open: boolean;
  onClose: () => void;
  initialFiles: File[] | null;
  folderId: string | null;
  /** Tek belge başarıyla eklenince/bulununca pencereyi kapatıp belgeyi aç. */
  autoOpen?: boolean;
}) {
  const [tab, setTab] = useState<Tab>('file');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [paste, setPaste] = useState('');
  const [pasteTitle, setPasteTitle] = useState('');
  const [url, setUrl] = useState('');
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const keyRef = useRef(0);
  const toast = useToast();

  const update = (key: number, patch: Partial<Job>) => setJobs((js) => js.map((j) => (j.key === key ? { ...j, ...patch } : j)));

  const runSource = async (src: ImportSource) => {
    const key = ++keyRef.current;
    setJobs((js) => [...js, { key, name: src.name, phase: 'snapshot' }]);
    try {
      const prepared = await prepareImport(src, (done, total) => update(key, { progress: { done, total } }));
      let decision: 'version' | 'separate' | 'skip' | 'open' = 'separate';
      if (prepared.duplicates.length) {
        // Dosya ile açıldıysa ve aynı içerik zaten rafta: sormadan mevcut belgeyi aç
        const dup = prepared.duplicates[0];
        const cur = autoOpen ? await getStorage().getVersion(dup.currentVersionId) : undefined;
        if (cur && cur.html === prepared.result.html) {
          update(key, { phase: 'done', docId: dup.id, prepared, existing: true });
          return;
        }
        decision = await new Promise((resolve) => update(key, { phase: 'ask', prepared, resolve }));
        if (decision === 'skip') {
          update(key, { phase: 'error', error: 'Atlandı', prepared });
          return;
        }
        if (decision === 'open') {
          update(key, { phase: 'done', docId: dup.id, prepared, existing: true });
          return;
        }
      }
      update(key, { phase: 'saving', prepared });
      const docId = await commitImport(
        prepared,
        decision === 'version' ? { kind: 'new-version', docId: prepared.duplicates[0].id } : { kind: 'separate' },
        folderId,
      );
      update(key, { phase: 'done', docId, prepared });
    } catch (e) {
      update(key, {
        phase: 'error',
        error: e instanceof Error ? e.message : String(e),
        hint: e instanceof UrlImportError ? e.hint : undefined,
      });
    }
  };

  const runAll = async (sources: ImportSource[]) => {
    setBusy(true);
    for (const s of sources) await runSource(s);
    setBusy(false);
  };

  const handleFiles = async (files: File[]) => {
    if (!files.length) return;
    const { sources, skipped } = await sourcesFromFiles(files);
    skipped.forEach((s) => toast(s, 'warning'));
    await runAll(sources);
  };

  useEffect(() => {
    if (open) {
      setJobs([]);
      if (initialFiles?.length) {
        setTab('file');
        void handleFiles(initialFiles);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFiles]);

  const finished = jobs.filter((j) => j.phase === 'done');
  const allDone = jobs.length > 0 && !busy;

  // Dosya ile açıldıysa: tek belge hazır olunca doğrudan aç
  useEffect(() => {
    if (open && autoOpen && allDone && jobs.length === 1 && finished.length === 1) {
      onClose();
      navigate({ name: 'doc', id: finished[0].docId! });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoOpen, allDone, jobs, finished.length]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="İçe aktar"
      size="lg"
      testId="import-dialog"
      footer={
        <>
          {allDone && finished.length === 1 && (
            <button
              className="btn-outline"
              data-testid="import-open"
              onClick={() => {
                onClose();
                navigate({ name: 'doc', id: finished[0].docId! });
              }}
            >
              Belgeyi aç
            </button>
          )}
          <button className="btn-primary" onClick={onClose} disabled={busy} data-testid="import-close">
            {jobs.length ? 'Bitti' : 'Kapat'}
          </button>
        </>
      }
    >
      <div className="mb-4 flex gap-1 rounded-lg bg-ink/5 p-1 dark:bg-white/5" role="tablist">
        {(
          [
            ['file', 'Dosya', 'file'],
            ['paste', 'Kod yapıştır', 'code'],
            ['url', 'URL', 'link'],
          ] as const
        ).map(([k, label, icon]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            data-testid={`import-tab-${k}`}
            onClick={() => setTab(k)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium ${tab === k ? 'bg-paper shadow-sm dark:bg-night-3' : 'text-ink-soft dark:text-cream-soft'}`}
          >
            <Icon name={icon} size={15} /> {label}
          </button>
        ))}
      </div>

      {tab === 'file' && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(false);
            void handleFiles(Array.from(e.dataTransfer.files));
          }}
          className={`flex flex-col items-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition ${over ? 'border-wood bg-wood/5 dark:border-amber dark:bg-amber/5' : 'border-ink/20 dark:border-white/15'}`}
        >
          <Icon name="upload" size={30} className="mb-2 text-ink-soft dark:text-cream-soft" />
          <p className="font-medium">.html, .htm ya da .zip dosyalarını buraya bırakın</p>
          <p className="mt-1 text-xs text-ink-soft dark:text-cream-soft">Birden çok dosya seçebilirsiniz. .zip içinde index.html ve göreli varlıklar olabilir.</p>
          <button
            className="btn-primary mt-4"
            disabled={busy}
            data-testid="import-pick"
            onClick={async () => handleFiles(await pickFiles('.html,.htm,.zip,text/html,application/zip'))}
          >
            Dosya seç
          </button>
          <input
            type="file"
            multiple
            accept=".html,.htm,.zip,text/html,application/zip"
            className="sr-only"
            data-testid="import-file-input"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              void handleFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
        </div>
      )}

      {tab === 'paste' && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!paste.trim()) return;
            void runAll([sourceFromPaste(paste, pasteTitle.trim() || 'Yapıştırılan sayfa')]);
            setPaste('');
          }}
        >
          <input className="input" placeholder="Başlık (boşsa <title> kullanılır)" value={pasteTitle} onChange={(e) => setPasteTitle(e.target.value)} />
          <textarea
            className="input h-48 font-mono text-xs"
            placeholder={'<!DOCTYPE html>\n<html>…'}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            data-testid="import-paste"
          />
          <button className="btn-primary" disabled={busy || !paste.trim()} data-testid="import-paste-submit">
            İçe aktar
          </button>
        </form>
      )}

      {tab === 'url' && (
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const key = ++keyRef.current;
            setBusy(true);
            try {
              const src = await sourceFromUrl(url);
              setBusy(false);
              await runAll([src]);
            } catch (err) {
              setBusy(false);
              setJobs((js) => [
                ...js,
                {
                  key,
                  name: url,
                  phase: 'error',
                  error: err instanceof Error ? err.message : String(err),
                  hint: err instanceof UrlImportError ? err.hint : undefined,
                },
              ]);
            }
          }}
        >
          <input className="input" type="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} data-testid="import-url" />
          <p className="text-xs text-ink-soft dark:text-cream-soft">
            Not: Çoğu site tarayıcı uygulamalarının sayfasını doğrudan indirmesine izin vermez (CORS). Başarısız olursa sayfayı .html olarak kaydedip sürükleyin.
          </p>
          <button className="btn-primary" disabled={busy || !url.trim()}>
            İndir ve içe aktar
          </button>
        </form>
      )}

      {jobs.length > 0 && (
        <ul className="mt-5 space-y-2" data-testid="import-jobs">
          {jobs.map((j) => (
            <JobRow key={j.key} job={j} />
          ))}
        </ul>
      )}
    </Modal>
  );
}

function JobRow({ job }: { job: Job }) {
  const [showMissing, setShowMissing] = useState(false);
  const r = job.prepared?.result;
  return (
    <li className="panel p-3 text-sm" data-testid="import-job" data-phase={job.phase}>
      <div className="flex items-center gap-2">
        {job.phase === 'done' ? (
          <Icon name="check" className="text-emerald-600" size={16} />
        ) : job.phase === 'error' ? (
          <Icon name="warning" className="text-red-600" size={16} />
        ) : (
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-wood border-t-transparent dark:border-amber dark:border-t-transparent" />
        )}
        <span className="min-w-0 flex-1 truncate font-medium">{job.prepared?.title ?? job.name}</span>
        <span className="shrink-0 text-xs text-ink-soft dark:text-cream-soft">
          {job.phase === 'snapshot' && (job.progress ? `Kaynaklar alınıyor ${job.progress.done}/${job.progress.total}` : 'Taranıyor…')}
          {job.phase === 'saving' && 'Kaydediliyor…'}
          {job.phase === 'done' &&
            (job.existing ? 'Zaten rafta' : r?.needsNetwork ? 'Eklendi · internet gerekli' : `Eklendi · ${r?.assetCount ?? 0} kaynak cihazda`)}
          {job.phase === 'error' && job.error}
        </span>
      </div>

      {job.phase === 'ask' && job.prepared && (
        <div className="mt-3 rounded-lg bg-amber-50 p-3 dark:bg-amber-900/20" data-testid="duplicate-prompt">
          <p className="text-amber-900 dark:text-amber-100">
            “{job.prepared.duplicates[0].title}” zaten kitaplığınızda. Ne yapılsın?
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button className="btn-primary !py-1 text-xs" data-testid="dup-new-version" onClick={() => job.resolve?.('version')}>
              Yeni sürüm olarak ekle <span className="opacity-75">(durum korunur)</span>
            </button>
            <button className="btn-outline !py-1 text-xs" data-testid="dup-separate" onClick={() => job.resolve?.('separate')}>
              Ayrı belge
            </button>
            <button className="btn-ghost !py-1 text-xs" data-testid="dup-open" onClick={() => job.resolve?.('open')}>
              Mevcut belgeyi aç
            </button>
            <button className="btn-ghost !py-1 text-xs" onClick={() => job.resolve?.('skip')}>
              Atla
            </button>
          </div>
        </div>
      )}

      {job.hint && (
        <p className="mt-2 rounded-lg bg-ink/5 p-2.5 text-xs leading-relaxed dark:bg-white/5" data-testid="import-hint">
          💡 {job.hint}
        </p>
      )}

      {r && r.missing.length > 0 && job.phase !== 'error' && (
        <div className="mt-2 text-xs">
          <button className="text-amber-800 underline dark:text-amber-300" onClick={() => setShowMissing(!showMissing)}>
            {r.missing.length} kaynak alınamadı {showMissing ? '▴' : '▾'}
          </button>
          {showMissing && (
            <ul className="mt-1 space-y-0.5 break-all text-ink-soft dark:text-cream-soft" data-testid="missing-list">
              {r.missing.map((m) => (
                <li key={m.url}>
                  <code>{m.url}</code> — {m.reason}
                </li>
              ))}
            </ul>
          )}
          {r.needsNetwork && <p className="mt-1 text-ink-soft dark:text-cream-soft">Bu kaynaklar orijinal adreslerinden yüklenecek; sayfa tam olarak yalnızca internet varken çalışır.</p>}
        </div>
      )}
    </li>
  );
}
