/** HTML belgesindeki dış kaynak referanslarını bulmak ve yeniden yazmak için ortak yardımcılar. */

export const ASSET_SCHEME = 'raf-asset:';
export const ASSET_RE = /raf-asset:([a-f0-9]{64})/g;

export type RefKind = 'script' | 'style' | 'binary';

export interface AttrRef {
  el: Element;
  attr: string;
  kind: RefKind;
  srcset?: boolean;
}

/** srcset ayrıştırma (data: URI'lerindeki virgüllere dayanıklı). */
export function parseSrcset(value: string): Array<{ url: string; descriptor: string }> {
  const out: Array<{ url: string; descriptor: string }> = [];
  let i = 0;
  const s = value;
  while (i < s.length) {
    while (i < s.length && /[\s,]/.test(s[i])) i++;
    if (i >= s.length) break;
    let start = i;
    while (i < s.length && !/\s/.test(s[i])) i++;
    let url = s.slice(start, i);
    let descriptor = '';
    if (url.endsWith(',')) {
      url = url.replace(/,+$/, '');
    } else {
      start = i;
      let depth = 0;
      while (i < s.length) {
        const c = s[i];
        if (c === '(') depth++;
        else if (c === ')') depth = Math.max(0, depth - 1);
        else if (c === ',' && depth === 0) break;
        i++;
      }
      descriptor = s.slice(start, i).trim();
      i++;
    }
    if (url) out.push({ url, descriptor });
  }
  return out;
}

export function serializeSrcset(items: Array<{ url: string; descriptor: string }>): string {
  return items.map((it) => (it.descriptor ? `${it.url} ${it.descriptor}` : it.url)).join(', ');
}

/** Belgedeki tüm kaynak niteliklerini toplar. */
export function collectAttrRefs(doc: Document): AttrRef[] {
  const refs: AttrRef[] = [];
  doc.querySelectorAll('script[src]').forEach((el) => refs.push({ el, attr: 'src', kind: 'script' }));
  doc.querySelectorAll('link[href]').forEach((el) => {
    const rel = (el.getAttribute('rel') || '').toLowerCase().split(/\s+/);
    if (rel.includes('stylesheet')) refs.push({ el, attr: 'href', kind: 'style' });
    else if (rel.some((r) => r === 'icon' || r === 'apple-touch-icon' || r === 'shortcut'))
      refs.push({ el, attr: 'href', kind: 'binary' });
  });
  doc
    .querySelectorAll('img[src], source[src], video[src], audio[src], track[src], input[type="image"][src], embed[src]')
    .forEach((el) => refs.push({ el, attr: 'src', kind: 'binary' }));
  doc.querySelectorAll('img[srcset], source[srcset]').forEach((el) =>
    refs.push({ el, attr: 'srcset', kind: 'binary', srcset: true }),
  );
  doc.querySelectorAll('video[poster]').forEach((el) => refs.push({ el, attr: 'poster', kind: 'binary' }));
  // SVG <image href> / xlink:href
  doc.querySelectorAll('image').forEach((el) => {
    if (el.getAttribute('href')) refs.push({ el, attr: 'href', kind: 'binary' });
    else if (el.getAttribute('xlink:href')) refs.push({ el, attr: 'xlink:href', kind: 'binary' });
  });
  return refs;
}

export function isSkippableUrl(url: string): boolean {
  const u = url.trim();
  return (
    !u ||
    u.startsWith('#') ||
    /^(data|blob|javascript|about|mailto|tel):/i.test(u) ||
    u.startsWith(ASSET_SCHEME)
  );
}

const EXT_MIME: Record<string, string> = {
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  html: 'text/html',
  htm: 'text/html',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  eot: 'application/vnd.ms-fontobject',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  mp4: 'video/mp4',
  webm: 'video/webm',
  vtt: 'text/vtt',
  wasm: 'application/wasm',
  txt: 'text/plain',
};

export function mimeFromPath(path: string): string | undefined {
  const clean = path.split(/[?#]/)[0];
  const ext = clean.slice(clean.lastIndexOf('.') + 1).toLowerCase();
  return EXT_MIME[ext];
}

export function normalizeMime(contentType: string | null | undefined, url: string, kind?: RefKind): string {
  const ct = (contentType || '').split(';')[0].trim().toLowerCase();
  const byExt = mimeFromPath(url);
  if (kind === 'script') return 'text/javascript';
  if (kind === 'style') return 'text/css';
  if (!ct || ct === 'application/octet-stream' || ct === 'text/plain') return byExt || ct || 'application/octet-stream';
  return ct;
}
