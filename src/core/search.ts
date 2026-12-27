import MiniSearch, { type SearchResult } from 'minisearch';
import type { DocumentRecord } from './types';

export interface SearchDoc {
  id: string;
  title: string;
  tags: string;
  text: string;
}

const trFold = (s: string) =>
  s
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i');

/** Başlık, etiket ve görünen metin üzerinde anlık tam metin arama. */
export class SearchIndex {
  private ms: MiniSearch<SearchDoc>;
  private sigs = new Map<string, string>();

  constructor() {
    this.ms = new MiniSearch<SearchDoc>({
      fields: ['title', 'tags', 'text'],
      storeFields: ['title'],
      processTerm: (term) => {
        const t = trFold(term);
        return t.length > 0 ? t : null;
      },
      searchOptions: {
        boost: { title: 4, tags: 3, text: 1 },
        prefix: true,
        fuzzy: (term) => (term.length > 4 ? 0.2 : false),
        combineWith: 'AND',
      },
    });
  }

  /** Belgeleri indeksle eşitler; yalnızca değişenler yeniden indekslenir. */
  sync(docs: DocumentRecord[], texts: Map<string, string>) {
    const alive = new Set<string>();
    for (const d of docs) {
      alive.add(d.id);
      const text = texts.get(d.id) ?? '';
      const sig = `${d.title}|${d.tags.join(',')}|${d.updatedAt}|${text.length}`;
      if (this.sigs.get(d.id) === sig) continue;
      if (this.sigs.has(d.id)) this.ms.discard(d.id);
      this.ms.add({ id: d.id, title: d.title, tags: d.tags.join(' '), text });
      this.sigs.set(d.id, sig);
    }
    for (const id of Array.from(this.sigs.keys())) {
      if (!alive.has(id)) {
        this.ms.discard(id);
        this.sigs.delete(id);
      }
    }
  }

  search(query: string, limit = 50): SearchResult[] {
    const q = query.trim();
    if (!q) return [];
    return this.ms.search(q).slice(0, limit);
  }

  get size() {
    return this.ms.documentCount;
  }
}

/** Sonuç metninden eşleşmenin etrafındaki kısa bir alıntıyı çıkarır. */
export function snippet(text: string, terms: string[], radius = 60): string {
  if (!text) return '';
  const folded = trFold(text);
  let idx = -1;
  for (const t of terms) {
    idx = folded.indexOf(trFold(t));
    if (idx >= 0) break;
  }
  if (idx < 0) return text.slice(0, radius * 2) + (text.length > radius * 2 ? '…' : '');
  const start = Math.max(0, idx - radius);
  const end = Math.min(text.length, idx + radius);
  return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
}
