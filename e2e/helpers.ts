import { expect, type Page, type FrameLocator } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const fixture = (name: string) => join(FIXTURES, name);

export async function gotoApp(page: Page, hash = '#/') {
  await page.goto('/' + hash);
  await expect(page.getByTestId('library-title').or(page.getByTestId('doc-title'))).toBeVisible();
}

/** Belgenin içeriği: uygulama → frame.html → sandbox'lı srcdoc iframe */
export function docFrame(page: Page, testId = 'doc-frame'): FrameLocator {
  return page.frameLocator(`[data-testid="${testId}"]`).frameLocator('iframe');
}

export async function importFiles(page: Page, files: string[], onDuplicate?: 'version' | 'separate') {
  await page.getByTestId('open-import').click();
  const dialog = page.getByTestId('import-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('import-file-input').setInputFiles(files);
  if (onDuplicate) {
    await dialog.getByTestId(onDuplicate === 'version' ? 'dup-new-version' : 'dup-separate').click();
  }
  await expect(dialog.getByTestId('import-job')).toHaveCount(files.length);
  for (const job of await dialog.getByTestId('import-job').all()) {
    await expect(job).toHaveAttribute('data-phase', /done|error/, { timeout: 30_000 });
  }
}

export async function closeImport(page: Page) {
  await page.getByTestId('import-close').click();
  await expect(page.getByTestId('import-dialog')).toBeHidden();
}

export async function openDoc(page: Page, title: string) {
  await page.getByTestId('doc-card').filter({ hasText: title }).getByRole('link').first().click();
  await expect(page.getByTestId('doc-title')).toHaveText(title);
}

export async function waitSaved(page: Page) {
  await expect(page.getByTestId('save-status')).toHaveText('Kaydedildi ✓');
}

export async function addTodos(page: Page, items: string[]) {
  const f = docFrame(page);
  for (const it of items) {
    await f.locator('#yeni').fill(it);
    await f.locator('#ekle').click();
  }
  await expect(f.locator('#liste li')).toHaveCount(items.length);
}
