import { test, expect, _android as android, type AndroidDevice, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURES, docFrame, openDoc, waitSaved } from './helpers';

const APK = join(process.cwd(), 'release', `Raf-${JSON.parse(readFileSync('package.json', 'utf8')).version}-debug.apk`);
const PKG = 'app.raf.library';

let device: AndroidDevice;

test.beforeAll(async () => {
  [device] = await android.devices();
  expect(device, 'Bağlı Android cihaz/emülatör yok').toBeTruthy();
  await device.installApk(readFileSync(APK));
  await device.shell(`pm clear ${PKG}`);
});
test.afterAll(async () => device?.close());

async function openApp(): Promise<Page> {
  await device.shell(`am force-stop ${PKG}`);
  await device.shell(`am start -n ${PKG}/.MainActivity`);
  const webview = await device.webView({ pkg: PKG });
  const page = await webview.page();
  await expect(page.getByTestId('library-title')).toBeVisible();
  return page;
}

async function importFixture(page: Page, name: string) {
  await page.getByTestId('open-import').click();
  await page.getByTestId('import-file-input').setInputFiles({ name, mimeType: 'text/html', buffer: readFileSync(join(FIXTURES, name)) });
  await expect(page.getByTestId('import-job').last()).toHaveAttribute('data-phase', 'done');
  await page.getByTestId('import-close').click();
}

test('APK: içe aktarma, sandbox, uygulama kapatılıp açılınca ilerleme korunur', async () => {
  let page = await openApp();
  expect(page.url()).toMatch(/^https:\/\/localhost\//);
  await device.screenshot({ path: test.info().outputPath('android-kitaplik.png') });
  await importFixture(page, 'todo.html');
  await openDoc(page, 'Yapılacaklar Testi');
  const f = docFrame(page);
  for (const t of ['Telefon 1', 'Telefon 2', 'Telefon 3']) {
    await f.locator('#yeni').fill(t);
    await f.locator('#ekle').click();
  }
  await expect(f.locator('#liste li')).toHaveCount(3);
  await waitSaved(page);
  await device.screenshot({ path: test.info().outputPath('android-belge.png') });

  page = await openApp(); // uygulamayı tamamen kapatıp aç
  await openDoc(page, 'Yapılacaklar Testi');
  await expect(docFrame(page).locator('#liste li')).toHaveText(['Telefon 1', 'Telefon 2', 'Telefon 3']);

  // Kötü niyetli sayfa uygulamaya erişemez
  await page.getByTestId('back').click();
  await importFixture(page, 'evil.html');
  await openDoc(page, 'Kötü Niyetli Sayfa');
  await expect(docFrame(page).locator('body')).toHaveAttribute('data-done', '1');
  const out = await docFrame(page).locator('#out').textContent();
  expect(out).toContain('parent.document: engellendi (SecurityError)');
  expect(out).not.toMatch(/BAŞARILI/);
});
