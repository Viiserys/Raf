import { useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentRecord, Version } from '../../core/types';
import { getStorage } from '../../storage';
import { debounce, formatBytes, formatDate, randomToken, relativeTime, utf8Size } from '../../core/util';
import { renderDocument } from '../../core/render';
import { restoreVersion } from '../../services/documents';
import { useLive } from '../hooks/useLive';
import { DocFrame } from './DocFrame';
import { Icon } from './Icon';
import { Markdown } from './Markdown';
import { Modal, useDialogs, useToast } from './ui';

export function SidePanel({ title, onClose, children, testId }: { title: string; onClose: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <aside
      data-testid={testId}
      className="absolute inset-0 z-20 flex flex-col border-l border-ink/10 bg-paper sm:static sm:inset-auto sm:w-[380px] sm:shrink-0 dark:border-white/10 dark:bg-night-2"
    >
      <div className="flex items-center gap-2 border-b border-ink/10 px-4 py-2.5 dark:border-white/10">
        <h2 className="flex-1 font-serif text-base font-semibold">{title}</h2>
        <button className="icon-btn -mr-2" onClick={onClose} aria-label="Paneli kapat">
          <Icon name="x" />
        </button>
      </div>
      <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-auto">{children}</div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Notlar paneli: otomatik kaydedilen markdown
// ---------------------------------------------------------------------------
export function NotesPanel({ docId, onClose }: { docId: string; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const save = useMemo(
    () =>
      debounce(async (md: string) => {
        await getStorage().putNote({ docId, markdown: md, updatedAt: Date.now() });
        setStatus('saved');
      }, 400),
    [docId],
  );
  useEffect(() => {
    let alive = true;
    getStorage()
      .getNote(docId)
      .then((n) => alive && setText(n?.markdown ?? ''));
    return () => {
      alive = false;
      save.flush();
    };
  }, [docId, save]);
  useEffect(() => {
    const flush = () => save.flush();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [save]);

  return (
    <SidePanel title="Notlar" onClose={onClose} testId="notes-panel">
      <div className="flex items-center gap-1 border-b border-ink/10 px-3 py-1.5 text-xs dark:border-white/10">
        <button className={`btn-ghost !px-2 !py-1 text-xs ${mode === 'edit' ? '!bg-ink/10 dark:!bg-white/10' : ''}`} onClick={() => setMode('edit')}>
          Yaz
        </button>
        <button
          className={`btn-ghost !px-2 !py-1 text-xs ${mode === 'preview' ? '!bg-ink/10 dark:!bg-white/10' : ''}`}
          onClick={() => setMode('preview')}
        >
          Önizle
        </button>
        <span className="ml-auto text-ink-soft dark:text-cream-soft" data-testid="notes-status">
          {status === 'saving' ? 'Kaydediliyor…' : status === 'saved' ? 'Kaydedildi ✓' : 'Markdown desteklenir'}
        </span>
      </div>
      {text === null ? null : mode === 'edit' ? (
        <textarea
          data-testid="notes-input"
          className="min-h-0 flex-1 resize-none bg-transparent p-4 font-mono text-sm leading-relaxed outline-none placeholder:text-ink-soft/60 dark:placeholder:text-cream-soft/50"
          placeholder={'# Bu sayfa hakkında notlarım\n\n- Önemli nokta\n- **Sınavda çıkabilir**'}
          value={text}
          autoFocus
          onChange={(e) => {
            setText(e.target.value);
            setStatus('saving');
            save(e.target.value);
          }}
        />
      ) : (
        <div className="p-4">{text.trim() ? <Markdown source={text} /> : <p className="text-sm text-ink-soft">Henüz not yok.</p>}</div>
      )}
    </SidePanel>
  );
}

// ---------------------------------------------------------------------------
// Sürümler paneli
// ---------------------------------------------------------------------------
export function VersionsPanel({ doc, onClose, onRestored }: { doc: DocumentRecord; onClose: () => void; onRestored: () => void }) {
  const versions = useLive(() => getStorage().listVersions(doc.id), [doc.id], ['versions']);
  const [preview, setPreview] = useState<Version | null>(null);
  const { confirm } = useDialogs();
  const toast = useToast();
  return (
    <SidePanel title="Sürümler" onClose={onClose} testId="versions-panel">
      <p className="px-4 pt-3 text-xs text-ink-soft dark:text-cream-soft">
        Sürüm değişse de sayfadaki durumunuz (işaretlemeler, girdiler) korunur.
      </p>
      <ul className="space-y-2 p-3" data-testid="versions-list">
        {versions?.map((v, i) => {
          const current = v.id === doc.currentVersionId;
          return (
            <li key={v.id} className={`panel p-3 ${current ? 'ring-2 ring-wood/40 dark:ring-amber/40' : ''}`} data-testid="version-item">
              <div className="flex items-center gap-2">
                <span className="font-medium">Sürüm {versions.length - i}</span>
                {current && <span className="chip !bg-wood/15 !text-wood dark:!bg-amber/15 dark:!text-amber">Geçerli</span>}
                <span className="ml-auto text-xs text-ink-soft dark:text-cream-soft">{formatBytes(utf8Size(v.html))}</span>
              </div>
              <div className="mt-0.5 text-xs text-ink-soft dark:text-cream-soft" title={formatDate(v.createdAt)}>
                {relativeTime(v.createdAt)} · {v.note || '—'}
              </div>
              <div className="mt-2 flex gap-1.5">
                <button className="btn-outline !py-1 text-xs" onClick={() => setPreview(v)}>
                  <Icon name="eye" size={14} /> Önizle
                </button>
                {!current && (
                  <button
                    className="btn-outline !py-1 text-xs"
                    onClick={async () => {
                      if (!(await confirm({ title: 'Bu sürüm geri yüklensin mi?', message: 'Seçilen sürümün kopyası yeni geçerli sürüm olur. Hiçbir sürüm silinmez.', confirmLabel: 'Geri yükle' })))
                        return;
                      await restoreVersion(doc.id, v.id);
                      toast('Sürüm geri yüklendi', 'success');
                      onRestored();
                    }}
                  >
                    <Icon name="history" size={14} /> Geri yükle
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <VersionPreview version={preview} onClose={() => setPreview(null)} />
    </SidePanel>
  );
}

/** Salt okunur önizleme: mevcut durumla açılır, ama hiçbir değişiklik kaydedilmez. */
export function VersionPreview({ version, onClose }: { version: Version | null; onClose: () => void }) {
  const [html, setHtml] = useState<string | null>(null);
  const token = useRef(randomToken()).current;
  useEffect(() => {
    if (!version) return setHtml(null);
    let alive = true;
    (async () => {
      const st = getStorage();
      const ps = await st.getPageState(version.docId);
      const out = await renderDocument(version.html, st, {
        bridge: { token, local: ps?.local ?? {}, form: {}, scrollY: 0, formAutosave: false },
      });
      if (alive) setHtml(out);
    })();
    return () => {
      alive = false;
    };
  }, [version, token]);
  return (
    <Modal open={!!version} onClose={onClose} title={version ? `Önizleme — ${formatDate(version.createdAt)}` : ''} size="full">
      <div className="-mx-5 -my-4 h-[75vh]">
        <p className="border-b border-ink/10 bg-amber-50 px-4 py-1.5 text-xs text-amber-900 dark:border-white/10 dark:bg-amber-900/20 dark:text-amber-200">
          Önizleme modu: bu pencerede yaptığınız değişiklikler kaydedilmez.
        </p>
        <DocFrame html={html} token={token} testId="preview-frame" className="h-[calc(100%-28px)] w-full border-0 bg-white" />
      </div>
    </Modal>
  );
}
