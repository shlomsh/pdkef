import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';
import { makeAnnotatedAttachmentPdf } from '../../../../e2e/support/pdf.js';

// jsdom cannot reload a page, and the reload is what empties the page's memory: the whole of Clear, on a phone.
// Sign takes the file's comment out before it keeps it, so it holds a copy of its own.
test('Clear takes the file out of this browser, and the empty page says so', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  const file = { name: 'my-secret.pdf', mimeType: 'application/pdf', buffer: await makeAnnotatedAttachmentPdf({ note: 'Call Dana', attachment: 'original.pdf' }) };
  const recents = () => page.evaluate(() => JSON.stringify({ ...localStorage }).split('my-secret.pdf').length - 1);
  await page.goto('/sign/');
  await waitForIsland(page);
  await page.locator('#app input[type="file"]').first().setInputFiles(file);
  await expect.poll(recents).toBe(1);
  await page.goto('/redact/');
  await waitForIsland(page);
  await page.locator('#app input[type="file"]').first().setInputFiles(file);
  await expect(page.locator('[data-redact-workspace-ready="true"]')).toBeVisible();
  await expect.poll(recents).toBe(2);

  await page.locator('[data-clear-file]').click();
  const question = page.getByRole('dialog', { name: 'Clear this file?' });
  await expect(question).toContainText('my-secret.pdf');
  await question.getByRole('button', { name: 'Clear', exact: true }).click();

  const card = page.locator('[data-did-you-know="clear"]');
  await expect(card).toContainText('This file is gone from this browser');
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
