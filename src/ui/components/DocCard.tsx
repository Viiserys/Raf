import type { DocumentRecord, Folder } from '../../core/types';
import { formatBytes, relativeTime } from '../../core/util';
import { getStorage } from '../../storage';
import { exportStandalone } from '../../services/exportDoc';
import { formatDuration } from '../../services/studyTimer';
import { href } from '../router';
import { Icon } from './Icon';
import { Menu, useDialogs, useToast, type MenuItem } from './ui';
import { DOC_DRAG_TYPE } from './Sidebar';

const PALETTE = ['#7c4a1e', '#8b3a3a', '#2f5d50', '#2e4a7d', '#5b3f7a', '#7a5a1e', '#3d5a2a', '#7a2f55', '#2f6470', '#6a4b3a'];

export function coverColor(doc: DocumentRecord, folder?: Folder): string {
  if (doc.color) return doc.color;
  if (folder) return folder.color;
  let h = 0;
  for (const ch of doc.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export function OfflineBadge({ doc, compact }: { doc: DocumentRecord; compact?: boolean }) {
  return doc.offlineReady ? (
    <span className="chip !bg-emerald-100 !text-emerald-800 dark:!bg-emerald-900/30 dark:!text-emerald-300" title="Tüm kaynaklar cihazda; internetsiz açılır" data-testid="badge-offline">
      <Icon name="check" size={11} /> {compact ? '' : 'çevrimdışı hazır'}
    </span>
  ) : (
    <span
      className="chip !bg-amber-100 !text-amber-900 dark:!bg-amber-900/30 dark:!text-amber-200"
      title={'Alınamayan kaynaklar:\n' + doc.missingAssets.join('\n')}
      data-testid="badge-online"
    >
      <Icon name="online" size={11} /> {compact ? '' : 'internet gerekli'}
    </span>
  );
}

export function useDocMenu(doc: DocumentRecord, onMove: () => void, onCover: () => void): () => MenuItem[] {
  const { confirm, prompt } = useDialogs();
  const toast = useToast();
  const st = getStorage();
  return () => [
    { label: 'Aç', icon: 'book', onSelect: () => (location.hash = href({ name: 'doc', id: doc.id })) },
    {
      label: doc.pinned ? 'Sabitlemeyi kaldır' : 'Sabitle',
      icon: 'pin',
      testId: 'menu-pin',
      onSelect: () => st.updateDocument(doc.id, { pinned: !doc.pinned }),
    },
    {
      label: 'Yeniden adlandır',
      icon: 'edit',
      testId: 'menu-rename',
      onSelect: async () => {
        const t = await prompt({ title: 'Yeniden adlandır', defaultValue: doc.title, confirmLabel: 'Kaydet' });
        if (t && t.trim()) await st.updateDocument(doc.id, { title: t.trim(), updatedAt: Date.now() });
      },
    },
    {
      label: 'Etiketler',
      icon: 'tag',
      testId: 'menu-tags',
      onSelect: async () => {
        const t = await prompt({
          title: 'Etiketler',
          message: 'Virgülle ayırın (ör. sınav, tekrar).',
          defaultValue: doc.tags.join(', '),
          confirmLabel: 'Kaydet',
        });
        if (t === null) return;
        const tags = Array.from(new Set(t.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean)));
        await st.updateDocument(doc.id, { tags, updatedAt: Date.now() });
      },
    },
    { label: 'Kapak (emoji / renk)', icon: 'palette', onSelect: onCover },
    { label: 'Derse taşı…', icon: 'move', onSelect: onMove, testId: 'menu-move' },
    {
      label: 'Dışa aktar (.html)',
      icon: 'download',
      onSelect: () => exportStandalone(doc.id, true).catch((e) => toast(String(e), 'error')),
    },
    { separator: true, label: '' },
    {
      label: 'Sil',
      icon: 'trash',
      danger: true,
      testId: 'menu-delete',
      onSelect: async () => {
        if (
          await confirm({
            title: `“${doc.title}” silinsin mi?`,
            message: 'Belge, tüm sürümleri, sayfa durumu ve notlarıyla birlikte kalıcı olarak silinir. Bu işlem geri alınamaz.',
            confirmLabel: 'Kalıcı olarak sil',
            danger: true,
          })
        ) {
          await st.deleteDocument(doc.id);
          toast('Belge silindi');
        }
      },
    },
  ];
}

interface CardProps {
  doc: DocumentRecord;
  folder?: Folder;
  onMove: () => void;
  onCover: () => void;
  /** Toplam çalışma süresi (sn). */
  studySec?: number;
}

export function DocCard({ doc, folder, onMove, onCover, studySec }: CardProps) {
  const menu = useDocMenu(doc, onMove, onCover);
  const color = coverColor(doc, folder);
  return (
    <div className="group relative flex flex-col" data-testid="doc-card" data-doc-id={doc.id}>
      <a
        href={href({ name: 'doc', id: doc.id })}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DOC_DRAG_TYPE, doc.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        className="book-cover z-[1] flex aspect-[3/4] flex-col overflow-hidden rounded-lg p-3 pl-5 text-white transition duration-200 group-hover:-translate-y-1 group-hover:rotate-[-0.6deg]"
        style={{ background: `linear-gradient(160deg, ${color} 0%, color-mix(in srgb, ${color} 70%, black) 100%)` }}
        aria-label={doc.title}
      >
        <div className="flex items-start justify-between gap-1">
          <span className="text-3xl drop-shadow-sm sm:text-4xl">{doc.emoji ?? folder?.emoji ?? '📄'}</span>
          {doc.pinned && <Icon name="pin" size={15} className="opacity-90" />}
        </div>
        <div className="mt-auto">
          <div className="mb-2 h-px w-8 bg-white/50" />
          <h3 className="line-clamp-4 font-serif text-[15px] font-semibold leading-snug drop-shadow-sm sm:text-base" data-testid="doc-card-title">
            {doc.title}
          </h3>
          {folder && <p className="mt-1 truncate text-[11px] uppercase tracking-wider text-white/70">{folder.name}</p>}
        </div>
      </a>
      {/* Raf tahtası: komşu kartlarınkiyle birleşip kesintisiz bir raf oluşturur */}
      <div aria-hidden className="relative -mx-2.5 -mt-1 h-3 rounded-[2px] bg-shelf shadow-[0_4px_6px_-3px_rgba(60,35,10,.35)] dark:bg-night-3 dark:shadow-[0_4px_6px_-3px_rgba(0,0,0,.6)]" />
      <div className="mt-2 flex min-h-[40px] items-start gap-1 px-0.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1">
            <OfflineBadge doc={doc} />
            {doc.tags.slice(0, 2).map((t) => (
              <span key={t} className="chip">
                #{t}
              </span>
            ))}
          </div>
          <p className="mt-1 truncate text-[11px] text-ink-soft dark:text-cream-soft" data-testid="doc-card-meta">
            {relativeTime(doc.lastOpenedAt)}
            {studySec ? ` · ${formatDuration(studySec)}` : ''}
          </p>
        </div>
        <Menu
          items={menu}
          testId="doc-menu"
          trigger={(p) => (
            <button {...p} className="icon-btn !h-7 !w-7" aria-label="Belge menüsü" data-testid="doc-menu-btn">
              <Icon name="more" size={16} />
            </button>
          )}
        />
      </div>
    </div>
  );
}

export function DocRow({ doc, folder, onMove, onCover, studySec }: CardProps) {
  const menu = useDocMenu(doc, onMove, onCover);
  const color = coverColor(doc, folder);
  return (
    <li
      className="group flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/5 dark:hover:bg-white/5"
      data-testid="doc-card"
      data-doc-id={doc.id}
    >
      <a
        href={href({ name: 'doc', id: doc.id })}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(DOC_DRAG_TYPE, doc.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        className="flex min-w-0 flex-1 items-center gap-3"
      >
        <span className="book-cover flex h-12 w-9 shrink-0 items-center justify-center rounded-md text-lg" style={{ background: color }}>
          {doc.emoji ?? folder?.emoji ?? '📄'}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            {doc.pinned && <Icon name="pin" size={13} className="shrink-0 text-wood dark:text-amber" />}
            <span className="truncate font-medium" data-testid="doc-card-title">
              {doc.title}
            </span>
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-ink-soft dark:text-cream-soft">
            {folder && (
              <span>
                {folder.emoji} {folder.name} ·
              </span>
            )}
            <span>{relativeTime(doc.lastOpenedAt)}</span>
            {studySec ? <span>· {formatDuration(studySec)} çalışıldı</span> : null}
            {doc.tags.map((t) => (
              <span key={t} className="chip">
                #{t}
              </span>
            ))}
          </span>
        </span>
      </a>
      <span className="hidden text-xs text-ink-soft sm:block dark:text-cream-soft">{formatBytes(doc.sizeBytes)}</span>
      <OfflineBadge doc={doc} compact />
      <Menu
        items={menu}
        testId="doc-menu"
        trigger={(p) => (
          <button {...p} className="icon-btn !h-8 !w-8" aria-label="Belge menüsü" data-testid="doc-menu-btn">
            <Icon name="more" size={16} />
          </button>
        )}
      />
    </li>
  );
}
