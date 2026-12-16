import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../support/pdf.js';

// PDK-152: the share sheet sends the file as a POST that only a service worker keeps on the device. With the
// main worker gone, a second worker scoped to the share path must catch it. Only a real browser routes a
// navigation to the worker with the narrower scope.
test('a shared PDF still opens in Sign when the installed app lost its main worker', async ({ page, baseURL }) => {
  await page.goto('/sign/');
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations())
    .some((registration) => new URL(registration.scope).pathname === '/share-target/' && registration.active?.state === 'activated'))).toBe(true);
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration('/')).unregister());

  // What the share sheet sends: a multipart POST that no page of ours starts.
  await page.goto('about:blank');
  await page.setContent(`<form action="${baseURL}/share-target/" method="POST" enctype="multipart/form-data"><input type="file" name="pdf"><button>share</button></form>`);
  await page.setInputFiles('input', { name: 'shared-from-phone.pdf', mimeType: 'application/pdf', buffer: await makePdfBuffer('Shared') });
  await page.getByRole('button', { name: 'share' }).click();

  await expect(page).toHaveURL(`${baseURL}/sign/`);
  await expect(page.getByText('shared-from-phone', { exact: false }).first()).toBeVisible();
});
