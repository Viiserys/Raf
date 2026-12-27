import { useMemo, useState } from 'react';
import type { DocumentRecord, Folder } from '../../core/types';
import { getStorage } from '../../storage';
import { uid, collator } from '../../core/util';
import { href, type Route } from '../router';
import { Icon, type IconName } from './Icon';
import { Menu, Modal, useDialogs, useToast } from './ui';

export const FOLDER_COLORS = ['#7c4a1e', '#b4532a', '#c2410c', '#a16207', '#4d7c0f', '#047857', '#0e7490', '#1d4ed8', '#6d28d9', '#a21caf', '#be123c', '#57534e'];
export const FOLDER_EMOJIS = ['📘', '📗', '📕', '📙', '📓', '🧪', '🧮', '🧬', '🌍', '🏛️', '🎨', '🎵', '💻', '⚛️', '📐', '✏️', '🗂️', '⭐'];

export const DOC_DRAG_TYPE = 'application/x-raf-doc';

interface TreeNode {
  folder: Folder;
  children: TreeNode[];
}

function buildTree(folders: Folder[]): TreeNode[] {
  const map = new Map<string, TreeNode>();
  folders.forEach((f) => map.set(f.id, { folder: f, children: [] }));
  const roots: TreeNode[] = [];
  map.forEach((n) => {
    const p = n.folder.parentId ? map.get(n.folder.parentId) : null;
    (p ? p.children : roots).push(n);
  });
  const sort = (arr: TreeNode[]) => {
    arr.sort((a, b) => a.folder.order - b.folder.order || collator.compare(a.folder.name, b.folder.name));
    arr.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

/** Bir klasörün kendisi ve tüm alt klasörlerinin kimlikleri. */
export function folderDescendants(folders: Folder[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (f.parentId && out.has(f.parentId) && !out.has(f.id)) {
        out.add(f.id);
        grew = true;
      }
    }
  }
  return out;
}

export function Sidebar({
  route,
  folders,
  docs,
  onNavigate,
}: {
  route: Route;
  folders: Folder[];
  docs: DocumentRecord[];
  onNavigate?: () => void;
}) {
  const tree = useMemo(() => buildTree(folders), [folders]);
  const [editing, setEditing] = useState<Partial<Folder> | null>(null);
  const tags = useMemo(() => {
    const m = new Map<string, number>();
    docs.forEach((d) => d.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return Array.from(m).sort((a, b) => collator.compare(a[0], b[0]));
  }, [docs]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    docs.forEach((d) => d.folderId && m.set(d.folderId, (m.get(d.folderId) ?? 0) + 1));
    return m;
  }, [docs]);

  const isActive = (r: Route) => href(r) === href(route);

  const NavItem = ({ r, icon, label, count, testId }: { r: Route; icon: IconName; label: string; count?: number; testId?: string }) => (
    <a
      href={href(r)}
      onClick={onNavigate}
      data-testid={testId}
      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition ${
        isActive(r) ? 'bg-wood/12 font-semibold text-wood dark:bg-amber/12 dark:text-amber' : 'text-ink hover:bg-ink/5 dark:text-cream dark:hover:bg-white/5'
      }`}
    >
      <Icon name={icon} size={17} />
      <span className="flex-1 truncate">{label}</span>
      {count !== undefined && <span className="text-xs text-ink-soft dark:text-cream-soft">{count}</span>}
    </a>
  );

  return (
    <nav className="flex h-full flex-col gap-4 overflow-y-auto px-3 pb-4 pt-3 scroll-thin" aria-label="Kitaplık">
      <div className="space-y-0.5">
        <NavItem r={{ name: 'library', view: 'all' }} icon="library" label="Tüm belgeler" count={docs.length} testId="nav-all" />
        <NavItem r={{ name: 'library', view: 'pinned' }} icon="pin" label="Sabitlenenler" count={docs.filter((d) => d.pinned).length} testId="nav-pinned" />
        <NavItem r={{ name: 'library', view: 'recent' }} icon="clock" label="Son açılanlar" testId="nav-recent" />
        <NavItem r={{ name: 'stats' }} icon="chart" label="Çalışma" testId="nav-stats" />
      </div>

      <section>
        <div className="mb-1 flex items-center px-2.5">
          <h3 className="flex-1 text-[11px] font-bold uppercase tracking-wider text-ink-soft dark:text-cream-soft">Dersler</h3>
          <button
            className="icon-btn !h-7 !w-7"
            title="Yeni ders/klasör"
            aria-label="Yeni ders"
            data-testid="new-folder"
            onClick={() => setEditing({ parentId: null })}
          >
            <Icon name="plus" size={16} />
          </button>
        </div>
        {tree.length === 0 && (
          <button className="w-full rounded-lg border border-dashed border-ink/20 px-3 py-2 text-left text-xs text-ink-soft hover:bg-ink/5 dark:border-white/15 dark:text-cream-soft" onClick={() => setEditing({ parentId: null })}>
            + İlk dersinizi oluşturun
          </button>
        )}
        <ul className="space-y-0.5">
          {tree.map((n) => (
            <FolderNode key={n.folder.id} node={n} depth={0} route={route} counts={counts} onEdit={setEditing} onNavigate={onNavigate} />
          ))}
        </ul>
      </section>

      {tags.length > 0 && (
        <section>
          <h3 className="mb-1.5 px-2.5 text-[11px] font-bold uppercase tracking-wider text-ink-soft dark:text-cream-soft">Etiketler</h3>
          <div className="flex flex-wrap gap-1.5 px-2">
            {tags.map(([t, c]) => (
              <a
                key={t}
                href={href({ name: 'library', view: 'tag', tag: t })}
                onClick={onNavigate}
                className={`chip hover:!bg-wood/15 ${isActive({ name: 'library', view: 'tag', tag: t }) ? '!bg-wood !text-white dark:!bg-amber dark:!text-night' : ''}`}
              >
                #{t} <span className="opacity-60">{c}</span>
              </a>
            ))}
          </div>
        </section>
      )}

      <div className="mt-auto space-y-0.5 border-t border-ink/10 pt-3 dark:border-white/10">
        <NavItem r={{ name: 'settings' }} icon="settings" label="Ayarlar" testId="nav-settings" />
      </div>

      <FolderDialog value={editing} folders={folders} onClose={() => setEditing(null)} />
    </nav>
  );
}

function FolderNode({
  node,
  depth,
  route,
  counts,
  onEdit,
  onNavigate,
}: {
  node: TreeNode;
  depth: number;
  route: Route;
  counts: Map<string, number>;
  onEdit: (f: Partial<Folder>) => void;
  onNavigate?: () => void;
}) {
  const f = node.folder;
  const [open, setOpen] = useState(true);
  const [over, setOver] = useState(false);
  const { confirm } = useDialogs();
  const toast = useToast();
  const active = route.name === 'library' && route.view === 'folder' && route.id === f.id;
  return (
    <li>
      <div
        className={`group flex items-center gap-1 rounded-lg pr-1 text-sm transition ${
          active ? 'bg-wood/12 font-semibold text-wood dark:bg-amber/12 dark:text-amber' : 'hover:bg-ink/5 dark:hover:bg-white/5'
        } ${over ? 'ring-2 ring-wood dark:ring-amber' : ''}`}
        style={{ paddingLeft: 4 + depth * 14 }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(DOC_DRAG_TYPE)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setOver(true);
          }
        }}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => {
          setOver(false);
          const id = e.dataTransfer.getData(DOC_DRAG_TYPE);
          if (!id) return;
          e.preventDefault();
          await getStorage().updateDocument(id, { folderId: f.id });
          toast(`“${f.name}” dersine taşındı`, 'success');
        }}
        data-testid="folder-item"
        data-folder-id={f.id}
      >
        <button
          className={`flex h-6 w-5 items-center justify-center text-ink-soft dark:text-cream-soft ${node.children.length ? '' : 'invisible'}`}
          onClick={() => setOpen(!open)}
          aria-label={open ? 'Daralt' : 'Genişlet'}
        >
          <Icon name={open ? 'chevronDown' : 'chevronRight'} size={14} />
        </button>
        <a href={href({ name: 'library', view: 'folder', id: f.id })} onClick={onNavigate} className="flex min-w-0 flex-1 items-center gap-2 py-1.5">
          <span className="flex h-5 w-5 items-center justify-center rounded text-[13px]" style={{ background: f.color + '26' }}>
            {f.emoji}
          </span>
          <span className="truncate">{f.name}</span>
          <span className="ml-auto text-xs font-normal text-ink-soft dark:text-cream-soft">{counts.get(f.id) ?? ''}</span>
        </a>
        <Menu
          items={[
            { label: 'Alt klasör ekle', icon: 'plus', onSelect: () => onEdit({ parentId: f.id }) },
            { label: 'Düzenle', icon: 'edit', onSelect: () => onEdit(f) },
            {
              label: 'Sil',
              icon: 'trash',
              danger: true,
              onSelect: async () => {
                if (
                  await confirm({
                    title: `“${f.name}” silinsin mi?`,
                    message: 'Klasör silinir; içindeki belgeler ve alt klasörler bir üst seviyeye taşınır. Hiçbir belge silinmez.',
                    confirmLabel: 'Sil',
                    danger: true,
                  })
                )
                  await getStorage().deleteFolder(f.id);
              },
            },
          ]}
          trigger={(p) => (
            <button {...p} className="icon-btn !h-6 !w-6 opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label="Klasör menüsü">
              <Icon name="more" size={14} />
            </button>
          )}
        />
      </div>
      {open && node.children.length > 0 && (
        <ul className="space-y-0.5">
          {node.children.map((c) => (
            <FolderNode key={c.folder.id} node={c} depth={depth + 1} route={route} counts={counts} onEdit={onEdit} onNavigate={onNavigate} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function FolderDialog({ value, folders, onClose }: { value: Partial<Folder> | null; folders: Folder[]; onClose: () => void }) {
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState(FOLDER_EMOJIS[0]);
  const [color, setColor] = useState(FOLDER_COLORS[0]);
  const [lastValue, setLastValue] = useState<Partial<Folder> | null>(null);
  if (value !== lastValue) {
    setLastValue(value);
    if (value) {
      setName(value.name ?? '');
      setEmoji(value.emoji ?? FOLDER_EMOJIS[folders.length % FOLDER_EMOJIS.length]);
      setColor(value.color ?? FOLDER_COLORS[folders.length % FOLDER_COLORS.length]);
    }
  }
  const save = async () => {
    if (!name.trim() || !value) return;
    const f: Folder = {
      id: value.id ?? uid('f'),
      name: name.trim(),
      emoji,
      color,
      parentId: value.parentId ?? null,
      order: value.order ?? Date.now(),
    };
    await getStorage().putFolder(f);
    onClose();
  };
  return (
    <Modal
      open={!!value}
      onClose={onClose}
      title={value?.id ? 'Dersi düzenle' : 'Yeni ders'}
      size="sm"
      testId="folder-dialog"
      footer={
        <>
          <button className="btn-ghost" onClick={onClose}>
            Vazgeç
          </button>
          <button className="btn-primary" onClick={save} disabled={!name.trim()} data-testid="folder-save">
            Kaydet
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-4"
      >
        <div>
          <label className="label" htmlFor="folder-name">
            Ad
          </label>
          <input id="folder-name" className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ör. Fizik 101" data-testid="folder-name" />
        </div>
        <div>
          <span className="label">Emoji</span>
          <div className="flex flex-wrap gap-1">
            {FOLDER_EMOJIS.map((e) => (
              <button type="button" key={e} onClick={() => setEmoji(e)} className={`h-9 w-9 rounded-lg text-lg ${emoji === e ? 'bg-wood/15 ring-2 ring-wood dark:bg-amber/15 dark:ring-amber' : 'hover:bg-ink/5 dark:hover:bg-white/5'}`}>
                {e}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="label">Renk</span>
          <div className="flex flex-wrap gap-1.5">
            {FOLDER_COLORS.map((c) => (
              <button type="button" key={c} onClick={() => setColor(c)} aria-label={c} className={`h-7 w-7 rounded-full ${color === c ? 'ring-2 ring-offset-2 ring-ink dark:ring-cream dark:ring-offset-night-2' : ''}`} style={{ background: c }} />
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
}
