import { test, expect } from '@playwright/test';
import JSZip from 'jszip';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addTodos, closeImport, docFrame, fixture, gotoApp, importFiles, openDoc, waitSaved } from './helpers';

const CHART_JS = join(process.cwd(), 'node_modules/chart.js/dist/chart.umd.min.js');

test.describe('Raf kabul testleri', () => {
  test('1 — localStorage yapılacaklar listesi uygulama kapatılıp açılınca korunur', async ({ page, context }) => {
    await gotoApp(page);
    await importFiles(page, [fixture('todo.html')]);
    await closeImport(page);
    await openDoc(page, 'Yapılacaklar Testi');
    await addTodos(page, ['Türev', 'İntegral', 'Limit']);
    await waitSaved(page);

    // Uygulamayı kapat ve yeniden aç
    await page.close();
    const page2 = await context.newPage();
    await gotoApp(page2);
    await openDoc(page2, 'Yapılacaklar Testi');
    const f = docFrame(page2);
    await expect(f.locator('#liste li')).toHaveText(['Türev', 'İntegral', 'Limit']);
  });

  test('2 — CDN’den Chart.js kullanan sayfa ağ kapalıyken çiziliyor', async ({ page, context }) => {
    // CDN'i yerel Chart.js ile taklit et (CORS başlığıyla)
    await context.route(/cdn\.jsdelivr\.net/, (route) =>
      route.fulfill({ path: CHART_JS, contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' } }),
    );
    await gotoApp(page);
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20_000 }).catch(async () => {
      await page.reload();
      await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 20_000 });
    });
    await importFiles(page, [fixture('chart.html')]);
    await expect(page.getByTestId('import-job')).toContainText('kaynak cihazda');
    await closeImport(page);
    await expect(page.getByTestId('doc-card').filter({ hasText: 'Grafik Testi' }).getByTestId('badge-offline')).toBeVisible();

    // Ağı tamamen kapat
    await context.unroute(/cdn\.jsdelivr\.net/);
    await context.route(/cdn\.jsdelivr\.net/, (route) => route.abort('internetdisconnected'));
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('library-title')).toBeVisible();
    await openDoc(page, 'Grafik Testi');
    const body = docFrame(page).locator('body');
    await expect(body).toHaveAttribute('data-chart', 'ok');
    const painted = Number(await body.getAttribute('data-painted'));
    expect(painted).toBeGreaterThan(1000);
    await context.setOffline(false);
  });

  test('3 — aynı dosya yeniden yüklenince yeni sürüm oluşur, durum korunur', async ({ page }) => {
    await gotoApp(page);
    await importFiles(page, [fixture('todo.html')]);
    await closeImport(page);
    await openDoc(page, 'Yapılacaklar Testi');
    await addTodos(page, ['Bir', 'İki']);
    await waitSaved(page);
    await page.getByTestId('back').click();

    await importFiles(page, [fixture('todo.html')], 'version');
    await closeImport(page);
    await expect(page.getByTestId('doc-card')).toHaveCount(1);

    await openDoc(page, 'Yapılacaklar Testi');
    await expect(docFrame(page).locator('#liste li')).toHaveText(['Bir', 'İki']);
    await page.getByTestId('btn-versions').click();
    await expect(page.getByTestId('version-item')).toHaveCount(2);
  });

  test('4 — form otomatik kaydetme: metin, checkbox, radio, select yeniden açılınca yerinde', async ({ page }) => {
    await gotoApp(page);
    await importFiles(page, [fixture('form.html')]);
    await closeImport(page);
    await openDoc(page, 'Form Testi');
    // Form kaydetme varsayılan olarak açık
    await page.getByTestId('btn-state').click();
    await expect(page.getByTestId('toggle-form-autosave')).toContainText('Form alanlarını otomatik kaydet');
    await expect(page.getByTestId('toggle-form-autosave').locator('svg')).toBeVisible();
    await page.keyboard.press('Escape');

    const f = docFrame(page);
    await f.locator('#ad').fill('Ayşe Yılmaz');
    await f.locator('textarea[name=aciklama]').fill('Çok satırlı\naçıklama');
    await f.locator('#onay').check();
    await f.locator('input[value=ileri]').check();
    await f.locator('#ders').selectOption('fiz');
    await waitSaved(page);

    await page.reload();
    await expect(page.getByTestId('doc-title')).toHaveText('Form Testi');
    const g = docFrame(page);
    await expect(g.locator('#ad')).toHaveValue('Ayşe Yılmaz');
    await expect(g.locator('textarea[name=aciklama]')).toHaveValue('Çok satırlı\naçıklama');
    await expect(g.locator('#onay')).toBeChecked();
    await expect(g.locator('input[value=ileri]')).toBeChecked();
    await expect(g.locator('#ders')).toHaveValue('fiz');
    // Geri yüklemede change olayı tetiklendi: sayfanın kendi kodu tepki verdi
    await expect(g.locator('#yansima')).toHaveText('onaylandı');
  });

  test('4b — JS ile oluşturulan sınav şıkları (radio) kaydedilir, sayfanın kendi işaretlemesi geri gelir', async ({ page }) => {
    await gotoApp(page);
    await importFiles(page, [fixture('quiz.html')]);
    await closeImport(page);
    await openDoc(page, 'Deneme Sınavı');
    const f = docFrame(page);
    await f.locator('#q1o4').check();
    await f.locator('#q0o2').check();
    await expect(f.locator('#q1 .why')).toBeVisible();
    await expect(f.locator('#skor')).toHaveText('2 / 3');
    await waitSaved(page);
    await page.reload();
    const g = docFrame(page);
    await expect(g.locator('#q1o4')).toBeChecked();
    await expect(g.locator('#q0o2')).toBeChecked();
    // Sayfanın change dinleyicisi çalıştı: cevap açıklaması ve puan geri geldi
    await expect(g.locator('#q1 .why')).toBeVisible();
    await expect(g.locator('#skor')).toHaveText('2 / 3');
  });

  test('5 — tam yedek → IndexedDB silinir → geri yükleme: belgeler, durumlar, notlar eksiksiz', async ({ page }) => {
    await gotoApp(page);
    await importFiles(page, [fixture('todo.html'), fixture('form.html')]);
    await closeImport(page);
    await openDoc(page, 'Yapılacaklar Testi');
    await addTodos(page, ['Yedek 1', 'Yedek 2', 'Yedek 3']);
    await waitSaved(page);
    await page.getByTestId('btn-notes').click();
    await page.getByTestId('notes-input').fill('# Sınav notu\n- **önemli** madde');
    await expect(page.getByTestId('notes-status')).toHaveText('Kaydedildi ✓');
    await page.getByTestId('back').click();

    await page.getByTestId('nav-settings').click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('backup-download').click()]);
    expect(dl.suggestedFilename()).toMatch(/^raf-yedek-\d{8}-\d{6}\.zip$/);
    const zipPath = test.info().outputPath('yedek.zip');
    await dl.saveAs(zipPath);

    // IndexedDB'yi sil (uygulama sayfasından ayrılarak bağlantıyı kapat)
    await page.goto('/frame.html');
    const deleted = await page.evaluate(
      () =>
        new Promise<string>((res) => {
          const r = indexedDB.deleteDatabase('raf');
          r.onsuccess = () => res('ok');
          r.onerror = () => res('error');
          r.onblocked = () => res('blocked');
        }),
    );
    expect(deleted).toBe('ok');
    await gotoApp(page);
    await expect(page.getByTestId('empty-library')).toBeVisible();

    await page.goto('/#/settings');
    await page.getByTestId('backup-restore-input').setInputFiles(zipPath);
    await page.getByTestId('restore-confirm').click();
    await expect(page.getByText('2 belge geri yüklendi')).toBeVisible();
    await expect(page.getByTestId('doc-card')).toHaveCount(2);

    await openDoc(page, 'Yapılacaklar Testi');
    await expect(docFrame(page).locator('#liste li')).toHaveText(['Yedek 1', 'Yedek 2', 'Yedek 3']);
    await page.getByTestId('btn-notes').click();
    await expect(page.getByTestId('notes-input')).toHaveValue('# Sınav notu\n- **önemli** madde');
  });

  test('6 — window.parent.document’e erişmeye çalışan kötü niyetli sayfa engellenir', async ({ page }) => {
    await gotoApp(page);
    await importFiles(page, [fixture('evil.html')]);
    await closeImport(page);
    await openDoc(page, 'Kötü Niyetli Sayfa');
    const out = docFrame(page).locator('#out');
    await expect(docFrame(page).locator('body')).toHaveAttribute('data-done', '1');
    const text = await out.textContent();
    expect(text).toContain('parent.document: engellendi (SecurityError)');
    expect(text).toContain('top.document: engellendi (SecurityError)');
    expect(text).toContain('top.localStorage: engellendi (SecurityError)');
    expect(text).toContain('parent.parent: engellendi (SecurityError)');
    expect(text).toContain('top.location: engellendi');
    expect(text).not.toMatch(/: BAŞARILI/);

    // Uygulama etkilenmedi
    await expect(page.locator('body')).not.toContainText('HACKED');
    expect(await page.title()).toBe('Raf');
    expect(page.url()).toContain('localhost:4173');
    expect(await page.evaluate(() => localStorage.getItem('x'))).toBeNull();
    await page.getByTestId('back').click();
    await expect(page.getByTestId('library-title')).toHaveText('Tüm belgeler');
    await expect(page.getByTestId('doc-card')).toHaveCount(1);
  });

  test('7 — 200 belgelik kütüphanede arama 100 ms altında', async ({ page }) => {
    const zip = new JSZip();
    const words = 'matematik fizik kimya biyoloji tarih coğrafya edebiyat felsefe türev integral limit vektör olasılık hücre enerji'.split(' ');
    const now = Date.now();
    zip.file('manifest.json', JSON.stringify({ app: 'raf', format: 1, exportedAt: new Date().toISOString(), folders: [], settings: [] }));
    for (let i = 0; i < 200; i++) {
      const id = `d${String(i).padStart(4, '0')}`;
      const body = Array.from({ length: 400 }, (_, j) => words[(i * 3 + j) % words.length]).join(' ');
      const html = `<!DOCTYPE html><html><head><title>Ders ${i}</title></head><body><h1>Ders ${i} ${words[i % words.length]}</h1><p>${body}</p></body></html>`;
      const doc = {
        id, title: `Ders notu ${i} — ${words[i % words.length]}`, folderId: null, tags: [words[(i * 7) % words.length]], pinned: false,
        currentVersionId: `v${id}`, createdAt: now - i * 1000, updatedAt: now - i * 1000, lastOpenedAt: null, sizeBytes: html.length,
        offlineReady: true, missingAssets: [], formAutosave: false,
      };
      zip.file(`docs/${id}/document.json`, JSON.stringify(doc));
      zip.file(`docs/${id}/versions/v${id}.html`, html);
      zip.file(`docs/${id}/versions/v${id}.json`, JSON.stringify({ id: `v${id}`, docId: id, createdAt: now, note: '' }));
      zip.file(`docs/${id}/state.json`, JSON.stringify({ docId: id, local: {}, form: {}, scrollY: 0, updatedAt: now }));
      zip.file(`docs/${id}/text.txt`, `Ders ${i} ${body}`);
    }
    zip.file('assets/index.json', '[]');
    const zipPath = test.info().outputPath('200.zip');
    writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer' }));

    await page.goto('/#/settings');
    await expect(page.getByTestId('backup-section')).toBeVisible();
    await page.getByTestId('backup-restore-input').setInputFiles(zipPath);
    await page.getByTestId('restore-confirm').click();
    await expect(page.getByText('200 belge geri yüklendi')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('doc-card')).toHaveCount(200);

    const timings: number[] = [];
    for (const q of ['integral', 'olasılık hücre', 'ders notu 15', 'vekt', 'coğrafya']) {
      await page.keyboard.press('Control+K');
      const input = page.getByTestId('search-input');
      await expect(input).toBeVisible();
      const t0 = Date.now();
      await input.fill(q);
      await expect(page.getByTestId('search-result').first()).toBeVisible();
      const e2e = Date.now() - t0;
      const ms = Number(await page.getByTestId('search-results').getAttribute('data-search-ms'));
      timings.push(ms);
      console.log(`"${q}": arama+çizim ${ms} ms (uçtan uca ${e2e} ms)`);
      expect(ms).toBeLessThan(100);
      await page.keyboard.press('Escape');
    }
    expect(Math.max(...timings)).toBeLessThan(100);
  });

  test('8 — depolama köprüsü gerçek sandbox iframe’inde Storage gibi davranır', async ({ page }) => {
    await gotoApp(page);
    await importFiles(page, [fixture('bridge.html')]);
    await closeImport(page);
    await openDoc(page, 'Köprü Testi');
    const body = docFrame(page).locator('body');
    await expect(body).toHaveAttribute('data-result', /.+/);
    const r = JSON.parse((await body.getAttribute('data-result'))!);
    expect(r).toMatchObject({
      get: '12üç',
      length: 3,
      key1: 'b',
      afterDelete: null,
      json: '{"a":"1","c":"üç"}',
      keys: 'a,c',
      instance: true,
      session: '1',
      cookie: 'x=1',
    });
    expect(r.idb).toMatch(/hata/);
    // Desteklenmeyen API'ler kullanıcıya bildirilir
    await expect(page.getByTestId('unsupported-notice')).toContainText('IndexedDB');
    await expect(page.getByTestId('unsupported-notice')).toContainText('çerez');
    await waitSaved(page);
  });
});

test('dışa aktarılan bağımsız .html durumu taşır ve internetsiz açılır', async ({ page, context }) => {
  await gotoApp(page);
  await importFiles(page, [fixture('todo.html')]);
  await closeImport(page);
  await openDoc(page, 'Yapılacaklar Testi');
  await addTodos(page, ['Dışa', 'Aktar']);
  await waitSaved(page);
  await page.getByTestId('btn-export').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-confirm').click()]);
  const out = test.info().outputPath('disa.html');
  await dl.saveAs(out);
  const html = readFileSync(out, 'utf8');
  expect(html).toContain('"todos":"[\\"Dışa\\",\\"Aktar\\"]"');
  // Dosyayı bağımsız aç: gerçek localStorage tohumlanır
  const p = await context.newPage();
  await p.goto('file:///' + join(out).replace(/\\/g, '/'));
  await expect(p.locator('#liste li')).toHaveText(['Dışa', 'Aktar']);
});
