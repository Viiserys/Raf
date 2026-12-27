import { buildBridgeScript, type BridgeConfig } from './bridge/buildBridge';
import { rewriteCss } from './snapshot/css';
import { ASSET_SCHEME, parseSrcset, serializeSrcset } from './snapshot/resources';
import { serializeDocument } from './snapshot/snapshot';
import { blobToBytes, blobToText, bytesToBase64 } from './util';

export interface AssetSource {
  getAsset(hash: string): Promise<{ mime: string; blob: Blob } | undefined>;
}

/** Render sırasında tekrar tekrar base64/metin üretmemek için küçük bir önbellek. */
class AssetCache {
  private map = new Map<string, string>();
  private size = 0;
  constructor(private max = 60 * 1024 * 1024) {}
  get(k: string) {
    const v = this.map.get(k);
    if (v !== undefined) {
      this.map.delete(k);
      this.map.set(k, v);
    }
    return v;
  }
  set(k: string, v: string) {
    if (v.length > this.max / 4) return;
    this.map.set(k, v);
    this.size += v.length;
    while (this.size > this.max) {
      const first = this.map.keys().next().value as string;
      this.size -= this.map.get(first)!.length;
      this.map.delete(first);
    }
  }
}
const cache = new AssetCache();

const hashOf = (ref: string | null | undefined): string | null => {
  if (!ref) return null;
  const m = /^raf-asset:([a-f0-9]{64})$/.exec(ref.trim());
  return m ? m[1] : null;
};

/** Script/style içeriğinin bulunduğu etiketi erken kapatmasını önler. */
export const escapeScriptText = (s: string) => s.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
export const escapeStyleText = (s: string) => s.replace(/<\/(style)/gi, '<\\/$1');

export class AssetInliner {
  private missing = new Set<string>();
  constructor(private src: AssetSource) {}

  get missingHashes() {
    return Array.from(this.missing);
  }

  async text(hash: string): Promise<string | null> {
    const k = 't:' + hash;
    const c = cache.get(k);
    if (c !== undefined) return c;
    const a = await this.src.getAsset(hash);
    if (!a) {
      this.missing.add(hash);
      return null;
    }
    const t = await blobToText(a.blob);
    cache.set(k, t);
    return t;
  }

  async dataUri(hash: string): Promise<string | null> {
    const k = 'd:' + hash;
    const c = cache.get(k);
    if (c !== undefined) return c;
    const a = await this.src.getAsset(hash);
    if (!a) {
      this.missing.add(hash);
      return null;
    }
    let uri: string;
    if (a.mime === 'text/css') {
      // CSS data URI'si içindeki referanslar da gömülmeli
      uri = 'data:text/css;base64,' + bytesToBase64(new TextEncoder().encode(await this.css((await blobToText(a.blob)), 0)));
    } else {
      uri = `data:${a.mime || 'application/octet-stream'};base64,` + bytesToBase64(await blobToBytes(a.blob));
    }
    cache.set(k, uri);
    return uri;
  }

  /** CSS içindeki raf-asset referanslarını gömer: @import → içerik, url() → data URI. */
  async css(css: string, depth = 0): Promise<string> {
    if (!css.includes(ASSET_SCHEME)) return css;
    // Önce gerekli varlıkları topla, sonra eşzamanlı yeniden yaz
    const imports = new Map<string, string>();
    const uris = new Map<string, string>();
    const jobs: Promise<void>[] = [];
    rewriteCss(css, (ref) => {
      const h = hashOf(ref.url);
      if (!h) return null;
      if (ref.kind === 'import' && depth < 8 && !imports.has(h)) {
        imports.set(h, '');
        jobs.push(
          this.text(h).then(async (t) => {
            imports.set(h, t == null ? '' : (await this.css(t, depth + 1)).replace(/@charset\s+[^;]+;/gi, ''));
          }),
        );
      } else if (ref.kind === 'url' && !uris.has(h)) {
        uris.set(h, '');
        jobs.push(
          this.dataUri(h).then((u) => {
            uris.set(h, u ?? '');
          }),
        );
      }
      return null;
    });
    await Promise.all(jobs);
    return rewriteCss(css, (ref) => {
      const h = hashOf(ref.url);
      if (!h) return null;
      if (ref.kind === 'import') {
        const body = imports.get(h) ?? '';
        return ref.media ? `@media ${ref.media} {\n${body}\n}` : body;
      }
      const u = uris.get(h);
      return u ? `url("${u}")` : null;
    });
  }
}

export interface RenderOptions {
  bridge?: BridgeConfig;
  /** Bağımsız dışa aktarma için köprü yerine eklenecek script (ör. durum tohumlama). */
  headScript?: string;
}

/**
 * Saklanan sürüm HTML'ini iframe'e (ya da dışa aktarılacak dosyaya) verilecek son hâline getirir:
 * a) raf-asset referanslarını satır içine gömer, b) köprü scriptini <head>'in en başına ekler.
 */
export async function renderDocument(html: string, src: AssetSource, opts: RenderOptions = {}): Promise<string> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const inl = new AssetInliner(src);
  const jobs: Promise<void>[] = [];

  // Scriptler
  doc.querySelectorAll('script[src]').forEach((el) => {
    const h = hashOf(el.getAttribute('src'));
    if (!h) return;
    const deferred = el.hasAttribute('defer') || el.hasAttribute('async') || el.getAttribute('type') === 'module';
    jobs.push(
      (async () => {
        if (deferred) {
          // defer/async/module semantiğini korumak için data: URI src kullanılır
          const uri = await inl.dataUri(h);
          if (uri) el.setAttribute('src', uri);
          return;
        }
        const code = await inl.text(h);
        if (code == null) return;
        el.removeAttribute('src');
        el.removeAttribute('integrity');
        el.removeAttribute('crossorigin');
        el.textContent = escapeScriptText(code);
      })(),
    );
  });

  // Stil dosyaları → <style>
  doc.querySelectorAll('link[href]').forEach((el) => {
    const h = hashOf(el.getAttribute('href'));
    if (!h) return;
    const rel = (el.getAttribute('rel') || '').toLowerCase();
    jobs.push(
      (async () => {
        if (rel.split(/\s+/).includes('stylesheet')) {
          const css = await inl.text(h);
          if (css == null) return;
          const style = doc.createElement('style');
          const media = el.getAttribute('media');
          if (media) style.setAttribute('media', media);
          if (el.id) style.id = el.id;
          style.setAttribute('data-raf-href', '');
          style.textContent = escapeStyleText(await inl.css(css));
          el.replaceWith(style);
        } else {
          const uri = await inl.dataUri(h);
          if (uri) el.setAttribute('href', uri);
        }
      })(),
    );
  });

  // İkili kaynaklar
  const simpleAttrs: Array<[string, string]> = [
    ['img[src], source[src], video[src], audio[src], track[src], input[src], embed[src]', 'src'],
    ['video[poster]', 'poster'],
    ['image[href]', 'href'],
    ['image[xlink\\:href]', 'xlink:href'],
  ];
  for (const [sel, attr] of simpleAttrs) {
    let nodes: NodeListOf<Element>;
    try {
      nodes = doc.querySelectorAll(sel);
    } catch {
      continue;
    }
    nodes.forEach((el) => {
      const h = hashOf(el.getAttribute(attr));
      if (!h) return;
      jobs.push(
        inl.dataUri(h).then((u) => {
          if (u) el.setAttribute(attr, u);
        }),
      );
    });
  }
  doc.querySelectorAll('img[srcset], source[srcset]').forEach((el) => {
    const v = el.getAttribute('srcset')!;
    if (!v.includes(ASSET_SCHEME)) return;
    jobs.push(
      (async () => {
        const items = await Promise.all(
          parseSrcset(v).map(async (it) => {
            const h = hashOf(it.url);
            return h ? { url: (await inl.dataUri(h)) ?? it.url, descriptor: it.descriptor } : it;
          }),
        );
        el.setAttribute('srcset', serializeSrcset(items));
      })(),
    );
  });

  // Satır içi CSS
  doc.querySelectorAll('style').forEach((el) => {
    const css = el.textContent || '';
    if (!css.includes(ASSET_SCHEME)) return;
    jobs.push(
      inl.css(css).then((out) => {
        el.textContent = escapeStyleText(out);
      }),
    );
  });
  doc.querySelectorAll('[style]').forEach((el) => {
    const css = el.getAttribute('style') || '';
    if (!css.includes(ASSET_SCHEME)) return;
    jobs.push(
      inl.css(css).then((out) => {
        el.setAttribute('style', out);
      }),
    );
  });

  await Promise.all(jobs);

  // Köprü scripti: <head>'in en başı (sayfanın tüm scriptlerinden önce)
  const code = opts.bridge ? buildBridgeScript(opts.bridge) : opts.headScript;
  if (code) {
    const s = doc.createElement('script');
    s.setAttribute('data-raf', 'bridge');
    s.textContent = escapeScriptText(code);
    doc.head.insertBefore(s, doc.head.firstChild);
  }

  return serializeDocument(doc);
}
