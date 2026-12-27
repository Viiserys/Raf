import { describe, it, expect, beforeEach } from 'vitest';
import { DexieAdapter, RafDB } from '../../src/storage/dexie/DexieAdapter';
import { setStorage } from '../../src/storage';
import { buildBackupZip, parseBackupZip } from '../../src/backup/zipBackup';
import { createDocument, addVersion } from '../../src/services/documents';

let n = 0;
describe('tam yedek', () => {
  let a: DexieAdapter;
  beforeEach(() => {
    a = new DexieAdapter(new RafDB('test-' + n++));
    setStorage(a);
  });

  it('yedek → silme → geri yükleme eksiksiz', async () => {
    await a.putAsset({ hash: 'a'.repeat(64), url: 'https://x/y.js', mime: 'text/javascript', blob: new Blob(['Y']), size: 1 });
    await a.putFolder({ id: 'f1', name: 'Fizik', parentId: null, color: '#f00', emoji: '⚛️', order: 0 });
    const doc = await createDocument({ title: 'Ödev', html: `<html><body><script src="raf-asset:${'a'.repeat(64)}"></script></body></html>`, text: 'ödev', folderId: 'f1', offlineReady: true, missingAssets: [] });
    await addVersion(doc.id, { html: '<html><body>2</body></html>', text: '2', offlineReady: true, missingAssets: [], note: 'ikinci' });
    await a.putPageState({ docId: doc.id, local: { todos: '["a","b","c"]' }, form: { '#x': 'y' }, scrollY: 120, updatedAt: 5 });
    await a.putNote({ docId: doc.id, markdown: '# Notum\n- madde', updatedAt: 7 });
    await a.putSnapshot({ id: 's1', docId: doc.id, createdAt: 1, label: 'k', data: { local: { q: '1' }, form: {}, scrollY: 0 } });
    await a.setSetting('theme', 'dark');

    const zip = await buildBackupZip(a);
    await a.clearAll();
    expect(await a.listDocuments()).toHaveLength(0);

    const dump = await parseBackupZip(zip);
    await a.importAll(dump, 'replace');
    const docs = await a.listDocuments();
    expect(docs.map((d) => d.title)).toEqual(['Ödev']);
    expect(docs[0].folderId).toBe('f1');
    expect(await a.listVersions(doc.id)).toHaveLength(2);
    expect((await a.getPageState(doc.id))!.local).toEqual({ todos: '["a","b","c"]' });
    expect((await a.getPageState(doc.id))!.form).toEqual({ '#x': 'y' });
    expect((await a.getNote(doc.id))!.markdown).toBe('# Notum\n- madde');
    expect(await a.listSnapshots(doc.id)).toHaveLength(1);
    expect(await (await a.getAsset('a'.repeat(64)))!.blob.text()).toBe('Y');
    expect(await a.getSetting('theme')).toBe('dark');
    expect(await a.listFolders()).toHaveLength(1);
  });

  it('birleştirme mevcut veriyi korur, yenisini ekler', async () => {
    const d1 = await createDocument({ title: 'Bir', html: '<p>1</p>', text: '1', folderId: null, offlineReady: true, missingAssets: [] });
    const zip = await buildBackupZip(a);
    await a.clearAll();
    const d2 = await createDocument({ title: 'İki', html: '<p>2</p>', text: '2', folderId: null, offlineReady: true, missingAssets: [] });
    await a.importAll(await parseBackupZip(zip), 'merge');
    const ids = (await a.listDocuments()).map((d) => d.id).sort();
    expect(ids).toEqual([d1.id, d2.id].sort());
  });

  it('Raf yedeği olmayan zip reddedilir', async () => {
    const JSZip = (await import('jszip')).default;
    const z = new JSZip();
    z.file('a.txt', 'x');
    await expect(parseBackupZip(await z.generateAsync({ type: 'blob' }))).rejects.toThrow(/Raf yedeği değil/);
  });
});
