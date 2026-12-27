import { sha256Hex } from '../util';
import { extractText } from '../text';
import { rewriteCssAsync } from './css';
import {
  ASSET_SCHEME,
  collectAttrRefs,
  isSkippableUrl,
  normalizeMime,
  parseSrcset,
  serializeSrcset,
  type RefKind,
} from './resources';

export interface LoadedResource {
  bytes: Uint8Array;
  mime: string | null;
  /** Yönlendirme sonrası son URL (göreli CSS referansları buna göre çözülür). */
  finalUrl: string;
}

/** Mutlak bir URL'yi yükler; başarısızsa hata fırlatır. */
export type ResourceLoader = (absUrl: string) => Promise<LoadedResource>;

export interface AssetSink {
  has(hash: string): Promise<boolean>;
  put(asset: { hash: string; url: string; mime: string; blob: Blob; size: number }): Promise<void>;
}

export interface SnapshotOptions {
  /** Göreli yolların çözüleceği taban (URL ya da zip:// sahte tabanı). Yoksa göreli yollar çözülemez. */
  baseUrl: string | null;
  loader: ResourceLoader;
  sink: AssetSink;
  onProgress?: (done: number, total: number, url: string) => void;
  fallbackTitle?: string;
}

export interface SnapshotResult {
  html: string;
  title: string;
  text: string;
  /** Alınamayan kaynaklar (orijinal yazımı ile). */
  missing: Array<{ url: string; reason: string }>;
  /** Ağdan alınamayan (http/https) kaynak var mı → offlineReady=false. */
  needsNetwork: boolean;
  assetHashes: string[];
  assetCount: number;
}

/** zip içeriği için sahte, asla ağa çıkmayan taban. */
export const ZIP_BASE = 'https://raf-zip.invalid/';

function resolveUrl(ref: string, base: string | null): string | null {
  const r = ref.trim();
  if (r.startsWith('//')) return 'https:' + r;
  try {
    return new URL(r).href; // zaten mutlak
  } catch {
    if (!base) return null;
    try {
      return new URL(r, base).href;
    } catch {
      return null;
    }
  }
}

function isNetworkUrl(u: string) {
  return /^https?:/i.test(u) && !u.startsWith(ZIP_BASE);
}

export function serializeDocument(doc: Document): string {
  const dt = doc.doctype;
  const doctype = dt
    ? `<!DOCTYPE ${dt.name}${dt.publicId ? ` PUBLIC "${dt.publicId}"` : ''}${dt.systemId ? ` "${dt.systemId}"` : ''}>\n`
    : '';
  return doctype + doc.documentElement.outerHTML;
}

export function titleFromHtml(doc: Document, fallback = 'Adsız belge'): string {
  const t = doc.querySelector('title')?.textContent?.replace(/\s+/g, ' ').trim();
  if (t) return t;
  const h1 = doc.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim();
  return fallback || h1 || 'Adsız belge';
}

/**
 * HTML'deki dış kaynakları indirip varlık deposuna yazar ve referansları `raf-asset:<hash>` ile değiştirir.
 */
export async function snapshotHtml(html: string, opts: SnapshotOptions): Promise<SnapshotResult> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  let base = opts.baseUrl;
  const baseEl = doc.querySelector('base[href]');
  if (baseEl) {
    base = resolveUrl(baseEl.getAttribute('href')!, base) ?? base;
    baseEl.remove();
  }

  const missing = new Map<string, string>();
  const hashes = new Set<string>();
  const inflight = new Map<string, Promise<string | null>>();
  let needsNetwork = false;
  let done = 0;
  let total = 0;

  const store = async (bytes: Uint8Array, url: string, mime: string): Promise<string> => {
    const hash = await sha256Hex(bytes);
    if (!(await opts.sink.has(hash))) {
      await opts.sink.put({ hash, url, mime, blob: new Blob([bytes as BlobPart], { type: mime }), size: bytes.length });
    }
    hashes.add(hash);
    return hash;
  };

  const fail = (original: string, abs: string | null, reason: string) => {
    missing.set(original, reason);
    if (abs && isNetworkUrl(abs)) needsNetwork = true;
  };

  /** Bir referansı yükler; CSS ise içindeki referanslar da özyinelemeli işlenir. Hash ya da null döner. */
  const fetchRef = (ref: string, refBase: string | null, kind: RefKind, depth = 0): Promise<string | null> => {
    const abs = resolveUrl(ref, refBase);
    if (!abs) {
      fail(ref, null, 'Göreli yol çözülemedi (dosyayı .zip olarak içe aktarın)');
      return Promise.resolve(null);
    }
    const key = kind + '|' + abs;
    const existing = inflight.get(key);
    if (existing) return existing;
    total++;
    const p = (async () => {
      try {
        const res = await opts.loader(abs);
        const mime = normalizeMime(res.mime, res.finalUrl || abs, kind);
        let bytes = res.bytes;
        if (kind === 'style' || mime === 'text/css') {
          if (depth > 8) throw new Error('@import derinliği çok fazla');
          const css = new TextDecoder().decode(bytes);
          const rewritten = await rewriteCssAsync(css, async (r) => {
            if (isSkippableUrl(r.url)) return null;
            const h = await fetchRef(r.url, res.finalUrl || abs, r.kind === 'import' ? 'style' : 'binary', depth + 1);
            if (!h) {
              const absChild = resolveUrl(r.url, res.finalUrl || abs);
              if (!absChild) return null;
              // Alınamadıysa mutlak URL'ye çevir: çevrimiçiyken yine de yüklenebilsin.
              return r.kind === 'import'
                ? `@import url("${absChild}")${r.media ? ' ' + r.media : ''};`
                : `url("${absChild}")`;
            }
            return r.kind === 'import'
              ? `@import url("${ASSET_SCHEME}${h}")${r.media ? ' ' + r.media : ''};`
              : `url("${ASSET_SCHEME}${h}")`;
          });
          bytes = new TextEncoder().encode(rewritten);
        }
        return await store(bytes, abs.startsWith(ZIP_BASE) ? abs.slice(ZIP_BASE.length) : abs, mime);
      } catch (e) {
        fail(ref, abs, e instanceof Error ? e.message : String(e));
        return null;
      } finally {
        done++;
        opts.onProgress?.(done, total, abs);
      }
    })();
    inflight.set(key, p);
    return p;
  };

  const absolutize = (ref: string) => {
    const abs = resolveUrl(ref, base);
    return abs && isNetworkUrl(abs) ? abs : ref;
  };

  const tasks: Promise<void>[] = [];

  for (const ref of collectAttrRefs(doc)) {
    const value = ref.el.getAttribute(ref.attr);
    if (!value) continue;
    if (ref.srcset) {
      const items = parseSrcset(value);
      tasks.push(
        (async () => {
          const out = await Promise.all(
            items.map(async (it) => {
              if (isSkippableUrl(it.url)) return it;
              const h = await fetchRef(it.url, base, 'binary');
              return { url: h ? ASSET_SCHEME + h : absolutize(it.url), descriptor: it.descriptor };
            }),
          );
          ref.el.setAttribute(ref.attr, serializeSrcset(out));
        })(),
      );
      continue;
    }
    if (isSkippableUrl(value)) continue;
    tasks.push(
      (async () => {
        const h = await fetchRef(value, base, ref.kind);
        if (h) {
          ref.el.setAttribute(ref.attr, ASSET_SCHEME + h);
          ref.el.removeAttribute('integrity'); // SRI satır içi içerikle eşleşmez
        } else {
          ref.el.setAttribute(ref.attr, absolutize(value));
        }
      })(),
    );
  }

  // Satır içi <style> blokları
  doc.querySelectorAll('style').forEach((el) => {
    const css = el.textContent || '';
    if (!/url\(|@import/i.test(css)) return;
    tasks.push(
      (async () => {
        el.textContent = await rewriteCssAsync(css, async (r) => {
          if (isSkippableUrl(r.url)) return null;
          const h = await fetchRef(r.url, base, r.kind === 'import' ? 'style' : 'binary');
          const target = h ? ASSET_SCHEME + h : absolutize(r.url);
          return r.kind === 'import'
            ? `@import url("${target}")${r.media ? ' ' + r.media : ''};`
            : `url("${target}")`;
        });
      })(),
    );
  });

  // style="" nitelikleri
  doc.querySelectorAll('[style]').forEach((el) => {
    const css = el.getAttribute('style') || '';
    if (!/url\(/i.test(css)) return;
    tasks.push(
      (async () => {
        el.setAttribute(
          'style',
          await rewriteCssAsync(css, async (r) => {
            if (r.kind !== 'url' || isSkippableUrl(r.url)) return null;
            const h = await fetchRef(r.url, base, 'binary');
            return `url('${h ? ASSET_SCHEME + h : absolutize(r.url)}')`;
          }),
        );
      })(),
    );
  });

  await Promise.all(tasks);
  // CSS özyinelemesi sırasında başlatılan işlerin de bitmesini bekle
  await Promise.all(inflight.values());

  // Kalan göreli bağlantıları (a[href]) URL tabanlı içe aktarmada mutlak yap
  if (base && isNetworkUrl(base)) {
    doc.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href')!;
      if (isSkippableUrl(href)) return;
      a.setAttribute('href', absolutize(href));
    });
  }

  return {
    html: serializeDocument(doc),
    title: titleFromHtml(doc, opts.fallbackTitle),
    text: extractText(doc),
    missing: Array.from(missing, ([url, reason]) => ({ url, reason })),
    needsNetwork,
    assetHashes: Array.from(hashes),
    assetCount: hashes.size,
  };
}

/** Tarayıcı fetch'i ile yükleyici (CORS gerektirir). */
export const fetchLoader: ResourceLoader = async (absUrl) => {
  if (absUrl.startsWith(ZIP_BASE)) throw new Error('zip içinde bulunamadı');
  let res: Response;
  try {
    res = await fetch(absUrl, { mode: 'cors', credentials: 'omit', redirect: 'follow' });
  } catch {
    throw new Error('Ağ hatası ya da CORS engeli');
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    mime: res.headers.get('content-type'),
    finalUrl: res.url || absUrl,
  };
};
