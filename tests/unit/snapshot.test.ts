import { describe, it, expect } from 'vitest';
import { findCssRefs, rewriteCss } from '../../src/core/snapshot/css';
import { parseSrcset } from '../../src/core/snapshot/resources';
import { snapshotHtml, ZIP_BASE, type ResourceLoader } from '../../src/core/snapshot/snapshot';
import { renderDocument } from '../../src/core/render';
import { sha256Hex } from '../../src/core/util';

const enc = (s: string) => new TextEncoder().encode(s);

function memorySink() {
  const map = new Map<string, { mime: string; blob: Blob; url: string }>();
  return {
    map,
    sink: { has: async (h: string) => map.has(h), put: async (a: any) => void map.set(a.hash, a) },
    source: { getAsset: async (h: string) => map.get(h) },
  };
}

const files: Record<string, { body: string; type: string }> = {
  'https://cdn.test/lib.js': { body: 'window.LIB = 1; var s = "</script>";', type: 'application/javascript' },
  'https://cdn.test/css/main.css': { body: '@import "base.css"; body{background:url(../img/bg.png)} @font-face{src:url("fonts/a.woff2") format("woff2")}', type: 'text/css' },
  'https://cdn.test/css/base.css': { body: 'h1{color:red}', type: 'text/css' },
  'https://cdn.test/img/bg.png': { body: 'PNGDATA', type: 'image/png' },
  'https://cdn.test/css/fonts/a.woff2': { body: 'FONT', type: 'font/woff2' },
  'https://cdn.test/a.png': { body: 'A', type: 'image/png' },
  'https://cdn.test/b.png': { body: 'B', type: 'image/png' },
};

const loader: ResourceLoader = async (url) => {
  const f = files[url];
  if (!f) throw new Error('Ağ hatası ya da CORS engeli');
  return { bytes: enc(f.body), mime: f.type, finalUrl: url };
};

describe('CSS ayrıştırma', () => {
  it('url() ve @import referanslarını bulur, yorumları atlar', () => {
    const refs = findCssRefs(`@import url('a.css') screen; /* url(x.png) */ .a{background:url( "b.png" )} .b{src:url(c.woff)}`);
    expect(refs.map((r) => [r.kind, r.url, r.media])).toEqual([
      ['import', 'a.css', 'screen'],
      ['url', 'b.png', undefined],
      ['url', 'c.woff', undefined],
    ]);
  });
  it('yeniden yazar', () => {
    expect(rewriteCss('a{b:url(x.png)}', (r) => `url(${r.url.toUpperCase()})`)).toBe('a{b:url(X.PNG)}');
  });
  it('srcset ayrıştırması data: virgüllerine dayanıklı', () => {
    expect(parseSrcset('a.png 1x, data:image/png;base64,AAA= 2x,c.png')).toEqual([
      { url: 'a.png', descriptor: '1x' },
      { url: 'data:image/png;base64,AAA=', descriptor: '2x' },
      { url: 'c.png', descriptor: '' },
    ]);
  });
});

describe('snapshot + render', () => {
  const html = `<!doctype html><html><head><title> Deneme  Sayfası </title>
    <link rel="stylesheet" href="https://cdn.test/css/main.css">
    <script src="https://cdn.test/lib.js" integrity="sha-xyz"></script>
    <script src="https://cdn.test/yok.js"></script>
    </head><body><h1>Merhaba</h1><p>Dünya</p><img src="//cdn.test/a.png" srcset="https://cdn.test/a.png 1x, https://cdn.test/b.png 2x">
    <div style="background:url('https://cdn.test/b.png')"></div><script>document.title</script></body></html>`;

  it('kaynakları indirir, sha256 ile saklar, başarısızları listeler', async () => {
    const m = memorySink();
    const r = await snapshotHtml(html, { baseUrl: null, loader, sink: m.sink });
    expect(r.title).toBe('Deneme Sayfası');
    expect(r.text).toContain('Merhaba Dünya');
    expect(r.missing).toEqual([{ url: 'https://cdn.test/yok.js', reason: 'Ağ hatası ya da CORS engeli' }]);
    expect(r.needsNetwork).toBe(true);
    // lib.js, main.css, base.css, bg.png, a.woff2, a.png, b.png
    expect(m.map.size).toBe(7);
    expect(r.html).toContain(`raf-asset:${await sha256Hex(enc(files['https://cdn.test/lib.js'].body))}`);
    expect(r.html).toContain('src="https://cdn.test/yok.js"');
    expect(r.html).not.toContain('integrity');
    // CSS varlığı iç referansları raf-asset ile yeniden yazılmış hâlde saklanır
    const css = Array.from(m.map.values()).find((a) => a.url.endsWith('main.css'))!;
    const cssText = await css.blob.text();
    expect(cssText).toMatch(/@import url\("raf-asset:[a-f0-9]{64}"\);/);
    expect(cssText).toMatch(/url\("raf-asset:[a-f0-9]{64}"\) format/);
  });

  it('aynı içerik tek kopya saklanır', async () => {
    const m = memorySink();
    await snapshotHtml(html, { baseUrl: null, loader, sink: m.sink });
    const before = m.map.size;
    await snapshotHtml(html.replace('Merhaba', 'Selam'), { baseUrl: null, loader, sink: m.sink });
    expect(m.map.size).toBe(before);
  });

  it('render tüm varlıkları satır içine gömer ve köprüyü en başa koyar', async () => {
    const m = memorySink();
    const r = await snapshotHtml(html, { baseUrl: null, loader, sink: m.sink });
    const out = await renderDocument(r.html, m.source, {
      bridge: { token: 't', local: { a: '1' }, form: {}, scrollY: 0, formAutosave: false },
    });
    expect(out).not.toContain('raf-asset:');
    expect(out).toContain('window.LIB = 1; var s = "<\\/script>";');
    expect(out).toContain('h1{color:red}');
    expect(out).toContain('data:image/png;base64,' + btoa('PNGDATA'));
    expect(out).toContain('data:font/woff2;base64,' + btoa('FONT'));
    const doc = new DOMParser().parseFromString(out, 'text/html');
    const first = doc.head.firstElementChild!;
    expect(first.tagName).toBe('SCRIPT');
    expect(first.getAttribute('data-raf')).toBe('bridge');
    expect(doc.querySelectorAll('script[src]').length).toBe(1); // yalnızca alınamayan
    expect(doc.querySelector('img')!.getAttribute('srcset')).toMatch(/^data:image\/png;base64,QQ== 1x, data:image\/png;base64,Qg== 2x$/);
  });

  it('zip içindeki göreli yolları çözer', async () => {
    const zipFiles: Record<string, string> = { 'site/css/s.css': 'p{background:url(../i.png)}', 'site/i.png': 'I', 'site/app.js': 'APP' };
    const zl: ResourceLoader = async (url) => {
      const p = decodeURIComponent(new URL(url).pathname.slice(1));
      if (!(p in zipFiles)) throw new Error('yok');
      return { bytes: enc(zipFiles[p]), mime: null, finalUrl: url };
    };
    const m = memorySink();
    const r = await snapshotHtml('<html><head><link rel=stylesheet href="css/s.css"><script src="./app.js"></script></head><body></body></html>', {
      baseUrl: ZIP_BASE + 'site/index.html',
      loader: zl,
      sink: m.sink,
    });
    expect(r.missing).toEqual([]);
    expect(r.needsNetwork).toBe(false);
    expect(m.map.size).toBe(3);
  });

  it('tabansız göreli yollar çözülemez ama ağ gerektirmez', async () => {
    const m = memorySink();
    const r = await snapshotHtml('<html><head><script src="local.js"></script></head></html>', { baseUrl: null, loader, sink: m.sink, fallbackTitle: 'dosya' });
    expect(r.missing[0].url).toBe('local.js');
    expect(r.needsNetwork).toBe(false);
    expect(r.title).toBe('dosya');
  });
});
