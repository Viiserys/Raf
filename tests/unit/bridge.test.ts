import { describe, it, expect, beforeEach, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { BRIDGE_RUNTIME } from '../../src/core/bridge/buildBridge';
import { parseBridgeMessage, applyStorageOp } from '../../src/core/bridge/messages';

type Posted = Record<string, any>;

/** Köprüyü (gömülen metnin aynısını) yeni bir jsdom penceresinde çalıştırır. */
function boot(config: Partial<{ local: Record<string, string>; form: Record<string, string>; formAutosave: boolean; scrollY: number }> = {}, html = '<!doctype html><html><head></head><body></body></html>') {
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'about:blank' });
  const win = dom.window as unknown as Window & typeof globalThis;
  const posted: Posted[] = [];
  // jsdom'da parent === window; postMessage'ı yakala
  (win as any).postMessage = (msg: Posted) => posted.push(msg);
  const fn = (win as any).eval(BRIDGE_RUNTIME);
  fn(win, { token: 'tok', local: {}, form: {}, scrollY: 0, formAutosave: false, ...config });
  return { win, posted, dom };
}

describe('depolama köprüsü — Storage arayüzü', () => {
  let win: Window & typeof globalThis;
  let posted: Posted[];
  beforeEach(() => {
    ({ win, posted } = boot({ local: { a: '1', b: '2' } }));
  });

  it('başlangıç verisini yükler', () => {
    expect(win.localStorage.getItem('a')).toBe('1');
    expect(win.localStorage.length).toBe(2);
  });

  it('setItem/getItem değeri dizeye çevirir', () => {
    win.localStorage.setItem('n', 42 as any);
    expect(win.localStorage.getItem('n')).toBe('42');
    win.localStorage.setItem('o', { x: 1 } as any);
    expect(win.localStorage.getItem('o')).toBe('[object Object]');
    expect(win.localStorage.getItem('yok')).toBeNull();
  });

  it('removeItem ve clear', () => {
    win.localStorage.removeItem('a');
    expect(win.localStorage.getItem('a')).toBeNull();
    expect(win.localStorage.length).toBe(1);
    win.localStorage.clear();
    expect(win.localStorage.length).toBe(0);
  });

  it('key(i) ekleme sırasını korur, sınır dışında null döner', () => {
    win.localStorage.setItem('c', '3');
    expect(win.localStorage.key(0)).toBe('a');
    expect(win.localStorage.key(2)).toBe('c');
    expect(win.localStorage.key(3)).toBeNull();
    expect(win.localStorage.key(-1)).toBeNull();
  });

  it('length her işlemle güncellenir', () => {
    expect(win.localStorage.length).toBe(2);
    win.localStorage.setItem('a', 'x');
    expect(win.localStorage.length).toBe(2);
    win.localStorage.setItem('z', 'x');
    expect(win.localStorage.length).toBe(3);
  });

  it('Proxy: nokta ve köşeli parantez erişimi, delete, in', () => {
    (win.localStorage as any).foo = 'x';
    expect(win.localStorage.getItem('foo')).toBe('x');
    expect((win.localStorage as any)['foo']).toBe('x');
    (win.localStorage as any)['bar'] = 5;
    expect(win.localStorage.getItem('bar')).toBe('5');
    expect('foo' in win.localStorage).toBe(true);
    delete (win.localStorage as any).foo;
    expect(win.localStorage.getItem('foo')).toBeNull();
    expect((win.localStorage as any).yok).toBeUndefined();
  });

  it('yöntem adındaki anahtarlar yöntemleri gölgelemez', () => {
    win.localStorage.setItem('getItem', 'x');
    expect(typeof win.localStorage.getItem).toBe('function');
    expect(win.localStorage.getItem('getItem')).toBe('x');
  });

  it('length atanamaz', () => {
    (win.localStorage as any).length = 99;
    expect(win.localStorage.length).toBe(2);
  });

  it('JSON.stringify ve Object.keys gerçek Storage gibi davranır', () => {
    expect(JSON.stringify(win.localStorage)).toBe('{"a":"1","b":"2"}');
    expect(Object.keys(win.localStorage)).toEqual(['a', 'b']);
    expect({ ...win.localStorage }).toEqual({ a: '1', b: '2' });
    expect(Object.entries(win.localStorage)).toEqual([['a', '1'], ['b', '2']]);
  });

  it('instanceof Storage ve toStringTag', () => {
    expect(win.localStorage instanceof (win as any).Storage).toBe(true);
    expect(Object.prototype.toString.call(win.localStorage)).toBe('[object Storage]');
  });

  it('eksik argümanla TypeError fırlatır', () => {
    expect(() => (win.localStorage as any).getItem()).toThrow(/argument required/);
    expect(() => (win.localStorage as any).setItem('a')).toThrow(/arguments required/);
  });

  it('her yazma işleminde token ile postMessage gönderir', () => {
    win.localStorage.setItem('k', 'v');
    win.localStorage.removeItem('k');
    win.localStorage.clear();
    const st = posted.filter((p) => p.type === 'raf:storage');
    expect(st).toEqual([
      { type: 'raf:storage', token: 'tok', op: 'set', key: 'k', value: 'v' },
      { type: 'raf:storage', token: 'tok', op: 'remove', key: 'k' },
      { type: 'raf:storage', token: 'tok', op: 'clear' },
    ]);
  });

  it('değişmeyen değer ve olmayan anahtarın silinmesi mesaj üretmez', () => {
    win.localStorage.setItem('a', '1');
    win.localStorage.removeItem('yok');
    expect(posted.filter((p) => p.type === 'raf:storage')).toHaveLength(0);
  });

  it('sessionStorage yalnızca bellekte tutulur ve mesaj göndermez', () => {
    win.sessionStorage.setItem('s', '1');
    expect(win.sessionStorage.getItem('s')).toBe('1');
    expect(win.sessionStorage.length).toBe(1);
    expect(posted.filter((p) => p.type === 'raf:storage')).toHaveLength(0);
    expect(win.localStorage.getItem('s')).toBeNull();
  });

  it('sayfa kodu global localStorage adıyla da aynı shim\'e ulaşır', () => {
    (win as any).eval('localStorage.setItem("g", "1"); window.__v = localStorage.g;');
    expect((win as any).__v).toBe('1');
  });
});

describe('depolama köprüsü — form, link, desteklenmeyen API', () => {
  it('form alanlarını id > name > yol anahtarıyla gönderir', () => {
    const { win, posted } = boot(
      { formAutosave: true },
      '<!doctype html><html><head></head><body><input id="ad"><input name="soyad"><div><textarea></textarea></div><input type="checkbox" id="onay"><input type="password" id="sifre"></body></html>',
    );
    const doc = win.document;
    const fire = (el: HTMLInputElement | HTMLTextAreaElement, v: string | boolean) => {
      if (typeof v === 'boolean') (el as HTMLInputElement).checked = v;
      else el.value = v;
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
    };
    fire(doc.querySelector('#ad')!, 'Ali');
    fire(doc.querySelector('[name=soyad]')!, 'Veli');
    fire(doc.querySelector('textarea')!, 'not');
    fire(doc.querySelector('#onay')!, true);
    fire(doc.querySelector('#sifre')!, 'gizli');
    const form = posted.filter((p) => p.type === 'raf:form').map((p) => [p.key, p.value]);
    expect(form).toEqual([
      ['#ad', 'Ali'],
      ['name:soyad', 'Veli'],
      ['path:body:1>div:1>textarea:1', 'not'],
      ['#onay', 'true'],
    ]);
  });

  it('kayıtlı form değerlerini geri yükler ve olay tetikler', () => {
    const { win } = boot(
      { formAutosave: true, form: { '#ad': 'Ayşe', '#onay': 'true', 'radio:r': 'b' } },
      '<!doctype html><html><head></head><body><input id="ad"><input type="checkbox" id="onay"><input type="radio" name="r" value="a"><input type="radio" name="r" value="b"></body></html>',
    );
    const seen: string[] = [];
    win.document.addEventListener('change', (e) => seen.push((e.target as HTMLInputElement).id || (e.target as HTMLInputElement).value));
    win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
    expect((win.document.querySelector('#ad') as HTMLInputElement).value).toBe('Ayşe');
    expect((win.document.querySelector('#onay') as HTMLInputElement).checked).toBe(true);
    expect((win.document.querySelector('input[value=b]') as HTMLInputElement).checked).toBe(true);
    expect(seen).toEqual(['ad', 'onay', 'b']);
  });

  it('formAutosave kapalıyken form mesajı gönderilmez', () => {
    const { win, posted } = boot({ formAutosave: false }, '<!doctype html><html><head></head><body><input id="x"></body></html>');
    const el = win.document.querySelector('#x') as HTMLInputElement;
    el.value = 'a';
    el.dispatchEvent(new win.Event('input', { bubbles: true }));
    expect(posted.filter((p) => p.type === 'raf:form')).toHaveLength(0);
  });

  it('dış linkleri yeni sekmede açar', () => {
    const { win } = boot({}, '<!doctype html><html><head></head><body><a id="d" href="https://example.com/x">x</a><a id="c" href="#bolum">c</a><h2 id="bolum">B</h2></body></html>');
    const open = vi.fn();
    (win as any).open = open;
    const scrolled = vi.fn();
    (win.document.getElementById('bolum') as any).scrollIntoView = scrolled;
    const ev1 = new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    win.document.getElementById('d')!.dispatchEvent(ev1);
    expect(open).toHaveBeenCalledWith('https://example.com/x', '_blank', 'noopener,noreferrer');
    expect(ev1.defaultPrevented).toBe(true);
    win.document.getElementById('c')!.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    expect(scrolled).toHaveBeenCalled();
  });

  it('cookie erişimi yakalanır ve bildirilir', () => {
    const { win, posted } = boot();
    win.document.cookie = 'a=1; path=/';
    expect(win.document.cookie).toBe('a=1');
    expect(posted.filter((p) => p.type === 'raf:unsupported')).toEqual([{ type: 'raf:unsupported', token: 'tok', feature: 'cookie' }]);
  });

  it('Esc tuşunu uygulamaya iletir', () => {
    const { win, posted } = boot();
    win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));
    expect(posted.some((p) => p.type === 'raf:key' && p.key === 'Escape')).toBe(true);
  });
});

describe('mesaj doğrulaması', () => {
  it('yanlış token ve bilinmeyen tipleri reddeder', () => {
    expect(parseBridgeMessage({ type: 'raf:storage', token: 'x', op: 'clear' }, 'tok')).toBeNull();
    expect(parseBridgeMessage({ type: 'raf:evil', token: 'tok' }, 'tok')).toBeNull();
    expect(parseBridgeMessage('raf:storage', 'tok')).toBeNull();
    expect(parseBridgeMessage({ type: 'raf:storage', token: 'tok', op: 'set', key: 1, value: 'a' }, 'tok')).toBeNull();
    expect(parseBridgeMessage({ type: 'raf:scroll', token: 'tok', y: -5 }, 'tok')).toBeNull();
  });
  it('geçerli mesajları kabul eder ve uygular', () => {
    const m = parseBridgeMessage({ type: 'raf:storage', token: 'tok', op: 'set', key: 'a', value: 'b' }, 'tok');
    expect(m).toEqual({ type: 'raf:storage', op: 'set', key: 'a', value: 'b' });
    expect(applyStorageOp({ x: '1' }, m as any)).toEqual({ x: '1', a: 'b' });
    expect(applyStorageOp({ x: '1' }, { type: 'raf:storage', op: 'remove', key: 'x' })).toEqual({});
    expect(applyStorageOp({ x: '1' }, { type: 'raf:storage', op: 'clear' })).toEqual({});
  });
});

describe('depolama köprüsü — adsız radyo düğmeleri', () => {
  it('adsız radyo işaretli durumu kaydedilir ve geri yüklenir', () => {
    const { win, posted } = boot({ formAutosave: true }, '<!doctype html><html><head></head><body><input type="radio" id="r1"></body></html>');
    const el = win.document.querySelector('#r1') as HTMLInputElement;
    el.checked = true;
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    expect(posted.filter((p) => p.type === 'raf:form').map((p) => [p.key, p.value])).toEqual([['#r1', 'true']]);
    const b = boot({ formAutosave: true, form: { '#r1': 'true' } }, '<!doctype html><html><head></head><body><input type="radio" id="r1"></body></html>');
    b.win.document.dispatchEvent(new b.win.Event('DOMContentLoaded'));
    expect((b.win.document.querySelector('#r1') as HTMLInputElement).checked).toBe(true);
  });
});

describe('depolama köprüsü — data-raf-ignore', () => {
  it('işaretli bölümdeki alanlar kaydedilmez ve geri yüklenmez', () => {
    const html = '<!doctype html><html><head></head><body><div data-raf-ignore><input id="a"></div><input id="b"></body></html>';
    const { win, posted } = boot({ formAutosave: true, form: { '#a': 'eski' } }, html);
    win.document.dispatchEvent(new win.Event('DOMContentLoaded'));
    expect((win.document.querySelector('#a') as HTMLInputElement).value).toBe('');
    for (const id of ['a', 'b']) {
      const el = win.document.getElementById(id) as HTMLInputElement;
      el.value = 'x';
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
    }
    expect(posted.filter((p) => p.type === 'raf:form').map((p) => p.key)).toEqual(['#b']);
  });
});
