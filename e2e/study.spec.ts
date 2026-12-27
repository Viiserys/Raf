import { test, expect } from '@playwright/test';
import { closeImport, docFrame, fixture, gotoApp, importFiles, openDoc } from './helpers';

test('çalışma süresi: belgede geçen etkin süre sayılır, kartta ve Çalışma sayfasında görünür', async ({ page }) => {
  await gotoApp(page);
  await importFiles(page, [fixture('quiz.html')]);
  await closeImport(page);
  await openDoc(page, 'Deneme Sınavı');
  const f = docFrame(page);
  // ~16 sn etkin kullanım (tıklamalar belgenin içinde)
  for (let i = 0; i < 4; i++) {
    await f.locator(`#q${i % 3}o${i % 5}`).check();
    await page.waitForTimeout(4_000);
  }
  await page.getByTestId('back').click(); // görüntüleyiciden çıkınca süre kaydedilir
  await expect(page.getByTestId('doc-card-meta')).toContainText('1 dk’dan az');
  await page.getByTestId('nav-stats').click();
  await expect(page.getByTestId('stat-today')).toHaveText('1 dk’dan az');
  await expect(page.getByTestId('stats-docs')).toContainText('Deneme Sınavı');
  await expect(page.getByTestId('stat-streak')).toHaveText('0 gün'); // 1 dakikanın altı seriye sayılmaz
});

test('düzenleyici kaldırıldı', async ({ page }) => {
  await gotoApp(page);
  await importFiles(page, [fixture('todo.html')]);
  await closeImport(page);
  await openDoc(page, 'Yapılacaklar Testi');
  await expect(page.getByTestId('btn-edit')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Düzenle' })).toHaveCount(0);
});
