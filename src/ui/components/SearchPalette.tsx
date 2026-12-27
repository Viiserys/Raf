import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DocumentRecord } from '../../core/types';
import { snippet } from '../../core/search';
import { getStorage } from '../../storage';
import { navigate } from '../router';
import { getDocText, searchIndex, syncSearchIndex } from '../hooks/useSearch';
import { useLive } from '../hooks/useLive';
import { Icon } from './Icon';
import { Kbd } from './ui';

/** Ctrl+K: başlık, etiket ve görünen metin içinde anlık arama. */
export function SearchPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [ms, setMs] = useState<number | null>(null);
  const t0 = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const docs = useLive(() => getStorage().listDocuments(), [], ['documents']);
  const byId = useMemo(() => new Map((docs ?? []).map((d) => [d.id, d])), [docs]);

  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
      void syncSearchIndex();
      requestAnimationFrame(() => input.current?.focus());
    }
  }, [open]);

  const results = useMemo(() => {
    t0.current = performance.now();
    if (!q.trim()) {
      return (docs ?? [])
        .filter((d) => d.lastOpenedAt)
        .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))
        .slice(0, 8)
        .map((d) => ({ doc: d, terms: [] as string[] }));
    }
    return searchIndex
      .search(q, 30)
      .map((r) => ({ doc: byId.get(r.id as string), terms: r.terms }))
      .filter((r): r is { doc: DocumentRecord; terms: string[] } => !!r.doc);
  }, [q, docs, byId]);

  // Arama + çizim süresi (kabul testi 7 bunu okur)
  useLayoutEffect(() => {
    if (open && q.trim()) setMs(Math.round((performance.now() - t0.current) * 10) / 10);
  }, [results, open, q]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  if (!open) return null;

  const go = (d: DocumentRecord) => {
    onClose();
    navigate({ name: 'doc', id: d.id });
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 pt-[10vh] backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="anim-in w-full max-w-xl overflow-hidden rounded-2xl bg-paper shadow-2xl dark:bg-night-2" role="dialog" aria-label="Ara" data-testid="search-palette">
        <div className="flex items-center gap-3 border-b border-ink/10 px-4 dark:border-white/10">
          <Icon name="search" className="text-ink-soft dark:text-cream-soft" />
          <input
            ref={input}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSel((s) => Math.min(results.length - 1, s + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSel((s) => Math.max(0, s - 1));
              } else if (e.key === 'Enter' && results[sel]) {
                go(results[sel].doc);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }
            }}
            placeholder="Başlık, etiket ya da sayfa içeriğinde ara…"
            className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-ink-soft/60 dark:placeholder:text-cream-soft/50"
            data-testid="search-input"
            aria-label="Arama"
          />
          <Kbd>Esc</Kbd>
        </div>
        <ul ref={listRef} className="scroll-thin max-h-[55vh] overflow-y-auto p-2" data-testid="search-results" data-search-ms={ms ?? ''}>
          {!q.trim() && results.length > 0 && <li className="px-2 pb-1 pt-1 text-[11px] font-bold uppercase tracking-wider text-ink-soft dark:text-cream-soft">Son açılanlar</li>}
          {results.map((r, i) => (
            <li key={r.doc.id} data-index={i}>
              <button
                className={`flex w-full items-start gap-3 rounded-lg px-3 py-2 text-left ${i === sel ? 'bg-wood/10 dark:bg-amber/10' : 'hover:bg-ink/5 dark:hover:bg-white/5'}`}
                onMouseEnter={() => setSel(i)}
                onClick={() => go(r.doc)}
                data-testid="search-result"
              >
                <span className="mt-0.5 text-lg leading-none">{r.doc.emoji ?? '📄'}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{r.doc.title}</span>
                  {q.trim() && <span className="line-clamp-2 text-xs text-ink-soft dark:text-cream-soft">{snippet(getDocText(r.doc.id), r.terms)}</span>}
                  {r.doc.tags.length > 0 && (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {r.doc.tags.map((t) => (
                        <span key={t} className="chip">
                          #{t}
                        </span>
                      ))}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
          {q.trim() && results.length === 0 && <li className="px-3 py-8 text-center text-sm text-ink-soft dark:text-cream-soft">“{q}” için sonuç yok.</li>}
        </ul>
        {q.trim() && (
          <div className="border-t border-ink/10 px-4 py-1.5 text-[11px] text-ink-soft dark:border-white/10 dark:text-cream-soft">
            {results.length} sonuç · {ms ?? '–'} ms
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
