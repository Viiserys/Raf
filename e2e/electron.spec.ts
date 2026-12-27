import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addTodos, closeImport, docFrame, fixture, importFiles, openDoc, waitSaved } from './helpers';

const EXE = join(process.cwd(), 'release', 'win-unpacked', 'Raf.exe');
const userData = mkdtempSync(join(tmpdir(), 'raf-electron-'));

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({ executablePath: EXE, env: { ...process.env, RAF_USER_DATA: userData } });
  const page = await app.firstWindow();
  await expect(page.getByTestId('library-title')).toBeVisible();
  return { app, page };
}

test('paketlenmiş .exe: içe aktarma, çevrimdışı çalışma, kapatıp açınca ilerleme korunur', async () => {
  let { app, page } = await launch();
  expect(page.url()).toMatch(/^app:\/\/raf\/index\.html/);
  expect(await page.title()).toBe('Raf');
  await importFiles(page, [fixture('todo.html')]);
  await closeImport(page);
  await openDoc(page, 'Yapılacaklar Testi');
  await addTodos(page, ['Masaüstü 1', 'Masaüstü 2', 'Masaüstü 3']);
  await waitSaved(page);
  await app.close();

  ({ app, page } = await launch());
  await openDoc(page, 'Yapılacaklar Testi');
  await expect(docFrame(page).locator('#liste li')).toHaveText(['Masaüstü 1', 'Masaüstü 2', 'Masaüstü 3']);

  // Güvenlik: kötü niyetli sayfa ana pencereye erişemez
  await page.getByTestId('back').click();
  await importFiles(page, [fixture('evil.html')]);
  await closeImport(page);
  await openDoc(page, 'Kötü Niyetli Sayfa');
  await expect(docFrame(page).locator('body')).toHaveAttribute('data-done', '1');
  expect(await docFrame(page).locator('#out').textContent()).not.toMatch(/BAŞARILI/);
  await expect(page.locator('body')).not.toContainText('HACKED');
  await app.close();
});

test('paketlenmiş .exe: .html dosyasına çift tıklayınca Raf’ta açılır; aynı dosya tekrar açılınca kopya oluşmaz', async () => {
  const file = join(process.cwd(), 'e2e', 'fixtures', 'quiz.html');
  const dir = mkdtempSync(join(tmpdir(), 'raf-electron-open-'));
  const launchWith = async () => {
    const app = await electron.launch({ executablePath: EXE, args: [file], env: { ...process.env, RAF_USER_DATA: dir } });
    const page = await app.firstWindow();
    return { app, page };
  };
  let { app, page } = await launchWith();
  await expect(page.getByTestId('doc-title')).toHaveText('Deneme Sınavı', { timeout: 30_000 });
  await docFrame(page).locator('#q0o2').check();
  await waitSaved(page);
  // Çalışma süresi sayılıyor
  await page.mouse.move(10, 10);
  await app.close();

  // Aynı dosyaya yeniden çift tıklama: kopya yok, mevcut belge ve ilerlemesi açılır
  ({ app, page } = await launchWith());
  await expect(page.getByTestId('doc-title')).toHaveText('Deneme Sınavı', { timeout: 30_000 });
  await expect(docFrame(page).locator('#q0o2')).toBeChecked();
  await page.getByTestId('back').click();
  await expect(page.getByTestId('doc-card')).toHaveCount(1);
  await app.close();
});
