import { describe, it, expect } from 'vitest';
import { DexieAdapter, RafDB } from '../../src/storage/dexie/DexieAdapter';
import { mergeAccountLibraries } from '../../src/storage/legacyAccounts';
import { createDocument } from '../../src/services/documents';
import { setStorage } from '../../src/storage';

const doc = (title: string) => createDocument({ title, html: `<h1>${title}</h1>`, text: title, folderId: null, offlineReady: true, missingAssets: [] });

describe('eski hesap kitaplıklarının yerele kopyalanması', () => {
  it('belge, sürüm, ilerleme, not ve dosyalar eksiksiz gelir; eski veritabanı durur; ikinci açılışta tekrarlanmaz', async () => {
    const old = new DexieAdapter(new RafDB('raf-u-1111-2222'));
    setStorage(old);
    const a = await doc('Hesaptaki belge');
    await old.putFolder({ id: 'f1', name: 'Fizik', parentId: null, color: '#f00', emoji: '⚛️', order: 0 });
    await old.putPageState({ docId: a.id, local: { adim: '3' }, form: { ad: 'x' }, scrollY: 9, updatedAt: 5 });
    await old.putNote({ docId: a.id, markdown: 'notum', updatedAt: 5 });
    await old.putAsset({ hash: 'b'.repeat(64), url: 'https://x/y.js', mime: 'text/javascript', blob: new Blob(['Y']), size: 1 });
    await old.setSetting('syncCursor', 'eski');
    old.db.close();
    localStorage.setItem('sb-proje-auth-token', JSON.stringify({ user: { id: '1111-2222' } }));

    const local = new DexieAdapter(new RafDB('raf-hedef'));
    setStorage(local);
    const b = await doc('Yereldeki belge');

    expect(await mergeAccountLibraries(local)).toEqual({ added: 1, failed: [] });
    expect((await local.listDocuments()).map((d) => d.title).sort()).toEqual(['Hesaptaki belge', 'Yereldeki belge']);
    expect((await local.getVersion(a.currentVersionId))!.html).toBe('<h1>Hesaptaki belge</h1>');
    expect((await local.getPageState(a.id))!.local).toEqual({ adim: '3' });
    expect((await local.getNote(a.id))!.markdown).toBe('notum');
    expect(await (await local.getAsset('b'.repeat(64)))!.blob.text()).toBe('Y');
    expect(await local.listFolders()).toHaveLength(1);
    expect(await local.getSetting('syncCursor')).toBeUndefined();
    expect(localStorage.getItem('sb-proje-auth-token')).toBeNull();

    // Kullanıcı sonradan silerse belge geri gelmez
    await local.deleteDocument(a.id);
    expect(await mergeAccountLibraries(local)).toEqual({ added: 0, failed: [] });
    expect((await local.listDocuments()).map((d) => d.id)).toEqual([b.id]);

    // Eski veritabanına dokunulmadı
    const again = new DexieAdapter(new RafDB('raf-u-1111-2222'));
    expect((await again.listDocuments()).map((d) => d.title)).toEqual(['Hesaptaki belge']);
  });

  it('kopyalama başarısızsa tamamlandı sayılmaz ve sonraki açılışta yeniden denenir', async () => {
    const old = new DexieAdapter(new RafDB('raf-u-3333'));
    setStorage(old);
    await doc('Kurtarılacak');
    old.db.close();
    const local = new DexieAdapter(new RafDB('raf-hedef-2'));
    await local.setSetting('mergedAccountLibraries', ['raf-u-1111-2222']);
    const importAll = local.importAll.bind(local);
    local.importAll = async () => {
      throw new Error('disk dolu');
    };
    expect(await mergeAccountLibraries(local)).toEqual({ added: 0, failed: ['raf-u-3333'] });
    local.importAll = importAll;
    expect(await mergeAccountLibraries(local)).toEqual({ added: 1, failed: [] });
  });
});
