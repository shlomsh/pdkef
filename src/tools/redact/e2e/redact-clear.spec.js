import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';

// jsdom cannot reload a page, and the reload is what empties the page's memory: the whole of Clear, on a phone.
test('Clear takes the file out of this browser, and the empty page says so', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/redact/');
  await waitForIsland(page);
  await page.locator('#app input[type="file"]').first().setInputFiles({ name: 'my-secret.pdf', mimeType: 'application/pdf', buffer: await makePdfBuffer('SECRET 123') });
  await expect(page.locator('[data-redact-workspace-ready="true"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).toContain('my-secret');

  await page.locator('[data-clear-file]').click();
  const question = page.getByRole('dialog', { name: 'Clear this file?' });
  await expect(question).toContainText('my-secret.pdf');
  await question.getByRole('button', { name: 'Clear', exact: true }).click();

  const card = page.locator('[data-did-you-know="clear"]');
  await expect(card).toContainText('Cleared from Redact');
  const kept = await page.evaluate(async () => {
    const stores = await Promise.all((await indexedDB.databases()).map(({ name }) => new Promise((resolve) => {
      indexedDB.open(name).onsuccess = async ({ target: { result: db } }) => resolve(await Promise.all([...db.objectStoreNames].map((store) => new Promise((done) => {
        db.transaction(store).objectStore(store).getAll().onsuccess = (e) => done(e.target.result.map((r) => JSON.stringify(r)));
      }))));
    })));
    return JSON.stringify([stores, { ...localStorage }, { ...sessionStorage }]);
  });
  expect(kept).not.toContain('my-secret');

  await page.reload();
  await waitForIsland(page);
  await expect(page.locator('#app').getByText('Choose file', { exact: true })).toBeVisible();
  await expect(card).toHaveCount(0);
});

// The other version under test (src/tools/redact/lib/fileButtons.ts). Only a real page opens a picker, and reloads.
test('Next file opens the picker at once, and Erase file erases at once what has no work on it', async ({ page }) => {
  await page.goto('/redact/?buttons=open_erase');
  await waitForIsland(page);
  const pdf = async (name) => ({ name, mimeType: 'application/pdf', buffer: await makePdfBuffer(name) });
  await page.locator('#app input[type="file"]').first().setInputFiles(await pdf('first.pdf'));
  const picker = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Next file' }).click();
  await (await picker).setFiles(await pdf('second.pdf'));
  const recent = () => page.evaluate(() => JSON.stringify(localStorage));
  await expect.poll(recent).toContain('second');
  expect(await recent()).toContain('first');

  await page.getByRole('button', { name: 'Erase file' }).click();
  await expect(page.locator('[data-did-you-know="clear"]')).toContainText('Erased from Redact');
  expect(await recent()).not.toContain('second');
  expect(await recent()).toContain('first');
});
