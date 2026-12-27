import { test, expect } from '@playwright/test';
import { addTodos, closeImport, docFrame, fixture, gotoApp, importFiles, openDoc, waitSaved } from './helpers';

test('0.1 sürümünde hesaba kaydedilmiş belgeler açılışta yerel kitaplığa ilerlemesiyle gelir', async ({ page }) => {
  await gotoApp(page);
  await importFiles(page, [fixture('todo.html')]);
  await closeImport(page);
  await openDoc(page, 'Yapılacaklar Testi');
  await addTodos(page, ['Bir', 'İki']);
  await waitSaved(page);
  await page.goto('about:blank');

  // Yerel kitaplığı eski sürümün hesap kitaplığına dönüştür: raf → raf-u-…, yerel boş
  await page.goto('/icon.svg');
  await page.evaluate(async () => {
    const open = (name: string, v?: number, up?: (db: IDBDatabase) => void) =>
      new Promise<IDBDatabase>((ok, no) => {
        const r = indexedDB.open(name, v);
        r.onupgradeneeded = () => up?.(r.result);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
    const src = await open('raf');
    const names = Array.from(src.objectStoreNames);
    const shot = names.map((n) => {
      const s = src.transaction(n).objectStore(n);
      return { n, keyPath: s.keyPath as string, idx: Array.from(s.indexNames).map((i) => ({ i, k: s.index(i).keyPath, m: s.index(i).multiEntry })) };
    });
    const rows = await Promise.all(names.map((n) => new Promise<unknown[]>((ok) => (src.transaction(n).objectStore(n).getAll().onsuccess = (e) => ok((e.target as IDBRequest).result)))));
    const dst = await open('raf-u-test-hesap', src.version, (db) =>
      shot.forEach((s) => {
        const st = db.createObjectStore(s.n, { keyPath: s.keyPath });
        s.idx.forEach((x) => st.createIndex(x.i, x.k, { multiEntry: x.m }));
      }),
    );
    const tx = dst.transaction(names, 'readwrite');
    names.forEach((n, i) => rows[i].forEach((r) => tx.objectStore(n).put(r)));
    await new Promise((ok) => (tx.oncomplete = ok));
    src.close();
    dst.close();
    await new Promise((ok, no) => {
      const d = indexedDB.deleteDatabase('raf');
      d.onsuccess = ok;
      d.onerror = no;
    });
  });

  await gotoApp(page);
  await expect(page.getByText('1 belge bu cihazdaki kitaplığınıza aktarıldı')).toBeVisible();
  await expect(page.getByTestId('doc-card')).toHaveCount(1);
  await openDoc(page, 'Yapılacaklar Testi');
  await expect(docFrame(page).locator('#liste li')).toHaveText(['Bir', 'İki']);
  // Hesapla ilgili arayüz kalmadı
  await page.getByTestId('back').click();
  await expect(page.getByTestId('account-chip')).toHaveCount(0);
});
