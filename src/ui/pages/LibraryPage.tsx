import { useMemo, useState } from 'react';
import type { DocumentRecord, Folder } from '../../core/types';
import { collator } from '../../core/util';
import { getStorage } from '../../storage';
import { navigate, type LibraryRoute } from '../router';
import { useApp } from '../context';
import { useLive, useSetting } from '../hooks/useLive';
import { Icon } from '../components/Icon';
import { Kbd, Menu, Modal } from '../components/ui';
import { FOLDER_COLORS, FOLDER_EMOJIS, Sidebar, folderDescendants } from '../components/Sidebar';
import { DocCard, DocRow } from '../components/DocCard';
import { createSampleDocument } from '../components/Tour';
import { Banners } from '../components/Banners';
import { modKey } from '../../platform/env';
import { totalsByDoc } from '../../services/studyTimer';

type SortKey = 'name' | 'opened' | 'created';
const SORT_LABEL: Record<SortKey, string> = { name: 'Ada göre', opened: 'Son açılma', created: 'Eklenme tarihi' };

export function LibraryPage({ route }: { route: LibraryRoute }) {
  const docs = useLive(() => getStorage().listDocuments(), [], ['documents']);
  const folders = useLive(() => getStorage().listFolders(), [], ['folders']) ?? [];
  const studyLogs = useLive(() => getStorage().listStudy(), [], ['study']);
  const study = useMemo(() => totalsByDoc(studyLogs ?? []), [studyLogs]);
  const [sort, setSort] = useSetting<SortKey>('librarySort', 'opened');
  const [view, setView] = useSetting<'grid' | 'list'>('libraryView', 'grid');
  const [drawer, setDrawer] = useState(false);
  const [moving, setMoving] = useState<DocumentRecord | null>(null);
  const [cover, setCover] = useState<DocumentRecord | null>(null);
  const { openImport, openSearch } = useApp();

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);

  const { title, subtitle, list } = useMemo(() => {
    const all = docs ?? [];
    let list = all;
    let title = 'Tüm belgeler';
    let subtitle = '';
    if (route.view === 'pinned') {
      list = all.filter((d) => d.pinned);
      title = 'Sabitlenenler';
    } else if (route.view === 'recent') {
      list = all.filter((d) => d.lastOpenedAt).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)).slice(0, 30);
      title = 'Son açılanlar';
    } else if (route.view === 'folder') {
      const f = folderMap.get(route.id);
      const ids = folderDescendants(folders, route.id);
      list = all.filter((d) => d.folderId && ids.has(d.folderId));
      title = f ? `${f.emoji} ${f.name}` : 'Ders';
      subtitle = ids.size > 1 ? 'Alt klasörler dahil' : '';
    } else if (route.view === 'tag') {
      list = all.filter((d) => d.tags.includes(route.tag));
      title = `#${route.tag}`;
    }
    if (route.view !== 'recent') {
      list = [...list].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (sort === 'name') return collator.compare(a.title, b.title);
        if (sort === 'created') return b.createdAt - a.createdAt;
        return (b.lastOpenedAt ?? b.createdAt) - (a.lastOpenedAt ?? a.createdAt);
      });
    }
    return { title, subtitle, list };
  }, [docs, route, sort, folders, folderMap]);

  const empty = docs !== undefined && docs.length === 0;

  return (
    <div className="flex h-full">
      {/* Masaüstü kenar çubuğu */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-ink/10 bg-paper-2/60 lg:flex dark:border-white/10 dark:bg-night-2/60">
        <Brand />
        <Sidebar route={route} folders={folders} docs={docs ?? []} />
      </aside>
      {/* Mobil çekmece */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setDrawer(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <aside className="anim-in absolute inset-y-0 left-0 flex w-72 flex-col bg-paper shadow-2xl dark:bg-night-2" onClick={(e) => e.stopPropagation()}>
            <Brand />
            <Sidebar route={route} folders={folders} docs={docs ?? []} onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-2 border-b border-ink/10 px-3 py-2.5 sm:px-6 dark:border-white/10">
          <button className="icon-btn lg:hidden" onClick={() => setDrawer(true)} aria-label="Menü">
            <Icon name="menu" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-serif text-xl font-semibold sm:text-2xl" data-testid="library-title">
              {title}
            </h1>
            {subtitle && <p className="text-xs text-ink-soft dark:text-cream-soft">{subtitle}</p>}
          </div>
          <button
            className="hidden items-center gap-2 rounded-lg border border-ink/15 bg-white/60 px-3 py-1.5 text-sm text-ink-soft hover:bg-white md:flex dark:border-white/10 dark:bg-white/5 dark:text-cream-soft dark:hover:bg-white/10"
            onClick={openSearch}
            data-testid="open-search"
          >
            <Icon name="search" size={16} /> Ara… <Kbd>{modKey()}+K</Kbd>
          </button>
          <button className="icon-btn md:hidden" onClick={openSearch} aria-label="Ara">
            <Icon name="search" />
          </button>
          <Menu
            label="Sıralama ve görünüm"
            items={() => [
              ...(Object.keys(SORT_LABEL) as SortKey[]).map((k) => ({ label: SORT_LABEL[k], checked: sort === k, onSelect: () => setSort(k) })),
              { separator: true, label: '' },
              { label: 'Kart görünümü', icon: 'grid' as const, checked: view === 'grid', onSelect: () => setView('grid') },
              { label: 'Liste görünümü', icon: 'list' as const, checked: view === 'list', onSelect: () => setView('list'), testId: 'view-list' },
            ]}
            trigger={(p) => (
              <button {...p} className="icon-btn" aria-label="Sıralama ve görünüm" data-testid="view-menu">
                <Icon name={view === 'grid' ? 'grid' : 'list'} />
              </button>
            )}
          />
          <button className="btn-primary" onClick={() => openImport()} data-testid="open-import">
            <Icon name="upload" size={16} />
            <span className="hidden sm:inline">İçe aktar</span>
          </button>
        </header>

        <div className="scroll-thin flex-1 overflow-y-auto">
          <Banners />
          {empty ? (
            <EmptyLibrary onImport={() => openImport()} />
          ) : docs === undefined ? null : list.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-20 text-center text-ink-soft dark:text-cream-soft">
              <Icon name="book" size={36} className="mb-3 opacity-50" />
              <p>Bu rafta henüz belge yok.</p>
              {route.view === 'folder' && <p className="mt-1 text-sm">Belgeleri kenar çubuğundaki derse sürükleyebilir ya da buradayken içe aktarabilirsiniz.</p>}
            </div>
          ) : view === 'grid' ? (
            <div
              className="grid gap-x-5 gap-y-8 px-4 pb-10 pt-6 sm:px-6 [grid-template-columns:repeat(auto-fill,minmax(130px,1fr))] sm:[grid-template-columns:repeat(auto-fill,minmax(160px,1fr))]"
              data-testid="doc-grid"
            >
              {list.map((d) => (
                <DocCard key={d.id} doc={d} folder={d.folderId ? folderMap.get(d.folderId) : undefined} onMove={() => setMoving(d)} onCover={() => setCover(d)} studySec={study.get(d.id)} />
              ))}
            </div>
          ) : (
            <ul className="mx-auto max-w-4xl px-2 py-3 sm:px-4" data-testid="doc-list">
              {list.map((d) => (
                <DocRow key={d.id} doc={d} folder={d.folderId ? folderMap.get(d.folderId) : undefined} onMove={() => setMoving(d)} onCover={() => setCover(d)} studySec={study.get(d.id)} />
              ))}
            </ul>
          )}
        </div>
      </main>

      <MoveDialog doc={moving} folders={folders} onClose={() => setMoving(null)} />
      <CoverDialog doc={cover} onClose={() => setCover(null)} />
    </div>
  );
}

function Brand() {
  return (
    <a href="#/" className="flex items-center gap-2.5 px-5 pb-1 pt-4">
      <img src="/icon.svg" alt="" className="h-8 w-8 rounded-lg" />
      <span className="font-serif text-2xl font-semibold tracking-tight">Raf</span>
    </a>
  );
}

function EmptyLibrary({ onImport }: { onImport: () => void }) {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-6 py-14 text-center" data-testid="empty-library">
      <div className="mb-6 flex items-end gap-1.5">
        {['#7c4a1e', '#2f5d50', '#8b3a3a', '#2e4a7d'].map((c, i) => (
          <div key={c} className="book-cover rounded-md" style={{ background: c, width: 34 + (i % 2) * 6, height: 110 + ((i * 17) % 30) }} />
        ))}
      </div>
      <h2 className="font-serif text-3xl font-semibold">Rafınız boş</h2>
      <p className="mt-2 text-ink-soft dark:text-cream-soft">
        Kendi oluşturduğunuz HTML sayfalarını ders notu gibi buraya yükleyin. Kalıcı olarak saklanır, internetsiz açılır ve sayfada yaptığınız her şey o
        sayfaya özel kaydedilir.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <button className="btn-primary !px-4 !py-2" onClick={onImport}>
          <Icon name="upload" size={16} /> HTML içe aktar
        </button>
        <button
          className="btn-outline !px-4 !py-2"
          data-testid="start-sample"
          onClick={async () => {
            const id = await createSampleDocument();
            navigate({ name: 'doc', id });
          }}
        >
          <Icon name="sparkle" size={16} /> Örnekle başla — nasıl çalışır?
        </button>
      </div>
      <p className="mt-6 text-xs text-ink-soft dark:text-cream-soft">
        İpucu: .html, .htm ya da .zip dosyalarını bu pencereye sürükleyip bırakabilirsiniz. Kısayol: <Kbd>{modKey()}+O</Kbd>
      </p>
    </div>
  );
}

function MoveDialog({ doc, folders, onClose }: { doc: DocumentRecord | null; folders: Folder[]; onClose: () => void }) {
  const opts = useMemo(() => {
    const out: Array<{ f: Folder; depth: number }> = [];
    const walk = (parent: string | null, depth: number) => {
      folders
        .filter((f) => f.parentId === parent)
        .sort((a, b) => a.order - b.order)
        .forEach((f) => {
          out.push({ f, depth });
          walk(f.id, depth + 1);
        });
    };
    walk(null, 0);
    return out;
  }, [folders]);
  const move = async (id: string | null) => {
    if (doc) await getStorage().updateDocument(doc.id, { folderId: id });
    onClose();
  };
  return (
    <Modal open={!!doc} onClose={onClose} title="Derse taşı" size="sm" testId="move-dialog">
      <ul className="space-y-0.5">
        <li>
          <button className={`menu-item ${doc?.folderId == null ? 'font-semibold' : ''}`} onClick={() => move(null)}>
            📥 Derssiz (kök)
          </button>
        </li>
        {opts.map(({ f, depth }) => (
          <li key={f.id}>
            <button className={`menu-item ${doc?.folderId === f.id ? 'font-semibold' : ''}`} style={{ paddingLeft: 10 + depth * 16 }} onClick={() => move(f.id)} data-testid="move-target">
              {f.emoji} {f.name}
            </button>
          </li>
        ))}
        {!opts.length && <p className="text-sm text-ink-soft">Henüz ders yok. Kenar çubuğundan “+” ile oluşturun.</p>}
      </ul>
    </Modal>
  );
}

function CoverDialog({ doc, onClose }: { doc: DocumentRecord | null; onClose: () => void }) {
  const set = (patch: Partial<DocumentRecord>) => doc && getStorage().updateDocument(doc.id, patch);
  return (
    <Modal open={!!doc} onClose={onClose} title="Kapak" size="sm">
      <span className="label">Emoji</span>
      <div className="mb-4 flex flex-wrap gap-1">
        {['📄', ...FOLDER_EMOJIS].map((e) => (
          <button key={e} className={`h-9 w-9 rounded-lg text-lg hover:bg-ink/5 ${doc?.emoji === e ? 'bg-wood/15 ring-2 ring-wood' : ''}`} onClick={() => set({ emoji: e })}>
            {e}
          </button>
        ))}
      </div>
      <span className="label">Renk</span>
      <div className="flex flex-wrap gap-1.5">
        <button className="h-7 rounded-full border border-ink/20 px-2 text-xs" onClick={() => set({ color: undefined })}>
          Otomatik
        </button>
        {FOLDER_COLORS.map((c) => (
          <button key={c} aria-label={c} className={`h-7 w-7 rounded-full ${doc?.color === c ? 'ring-2 ring-ink ring-offset-2' : ''}`} style={{ background: c }} onClick={() => set({ color: c })} />
        ))}
      </div>
    </Modal>
  );
}
