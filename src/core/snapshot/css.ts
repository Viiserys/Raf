/**
 * CSS içindeki url(...) ve @import referanslarını bulur / yeniden yazar.
 * Yorumlar içindeki referanslar atlanır.
 */

export interface CssRef {
  kind: 'import' | 'url';
  url: string;
  /** Değiştirilecek aralık (yalnızca URL'nin kendisini değil, tüm ifadeyi kapsar). */
  start: number;
  end: number;
  /** @import için medya sorgusu (varsa). */
  media?: string;
}

const COMMENT_RE = /\/\*[\s\S]*?\*\//g;
const IMPORT_RE =
  /@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)|"([^"]*)"|'([^']*)')([^;]*);?/gi;
const URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]*))\s*\)/gi;

function commentRanges(css: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const m of css.matchAll(COMMENT_RE)) out.push([m.index!, m.index! + m[0].length]);
  return out;
}

function inRanges(pos: number, ranges: Array<[number, number]>) {
  return ranges.some(([a, b]) => pos >= a && pos < b);
}

export function findCssRefs(css: string): CssRef[] {
  const comments = commentRanges(css);
  const refs: CssRef[] = [];
  const importSpans: Array<[number, number]> = [];
  for (const m of css.matchAll(IMPORT_RE)) {
    const start = m.index!;
    if (inRanges(start, comments)) continue;
    const url = (m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '').trim();
    const media = (m[6] ?? '').trim();
    const end = start + m[0].length;
    importSpans.push([start, end]);
    if (url) refs.push({ kind: 'import', url, start, end, media: media || undefined });
  }
  for (const m of css.matchAll(URL_RE)) {
    const start = m.index!;
    if (inRanges(start, comments) || inRanges(start, importSpans)) continue;
    const url = (m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (url) refs.push({ kind: 'url', url, start, end: start + m[0].length });
  }
  return refs.sort((a, b) => a.start - b.start);
}

/** Referansları verilen fonksiyonla değiştirir; fonksiyon null dönerse ifade olduğu gibi kalır. */
export function rewriteCss(css: string, replace: (ref: CssRef) => string | null): string {
  const refs = findCssRefs(css);
  let out = '';
  let last = 0;
  for (const ref of refs) {
    const rep = replace(ref);
    if (rep == null) continue;
    out += css.slice(last, ref.start) + rep;
    last = ref.end;
  }
  return out + css.slice(last);
}

export async function rewriteCssAsync(
  css: string,
  replace: (ref: CssRef) => Promise<string | null>,
): Promise<string> {
  const refs = findCssRefs(css);
  const reps = await Promise.all(refs.map((r) => replace(r)));
  let out = '';
  let last = 0;
  refs.forEach((ref, i) => {
    const rep = reps[i];
    if (rep == null) return;
    out += css.slice(last, ref.start) + rep;
    last = ref.end;
  });
  return out + css.slice(last);
}
