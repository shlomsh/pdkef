import { test, expect } from '@playwright/test';
import { PDFDocument } from '@cantoo/pdf-lib';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// PDK-165: a device that runs short lowers Redact's limit for drawn pages, and keeps it lower for later visits. Safari
// and Firefox do not say how much memory a device has, so an old computer can start too high there: this runs in
// Chromium and in WebKit (playwright.config.js), where storage and the events that mark a killed tab differ.

const LIMIT_KEY = 'pdf-toolkit:redact-page-limit:v1';
const WORKING_KEY = 'pdf-toolkit:redact-working:v1';

async function makePdf() {
  const pdf = await PDFDocument.create();
  pdf.addPage([595, 842]);
  pdf.addPage([595, 842]);
  return Buffer.from(await pdf.save());
}

const stored = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.limit ?? null, LIMIT_KEY);
const working = (page) => page.evaluate((key) => sessionStorage.getItem(key), WORKING_KEY);

async function open(page) {
  await waitForIsland(page);
  await page.locator('input[type=file]').first().setInputFiles({ name: 'two.pdf', mimeType: 'application/pdf', buffer: await makePdf() });
  await expect(page.locator('[data-redact-workspace-ready="true"]')).toBeAttached();
}

test('a device that runs short lowers the limit at once and keeps it, and a reload is not a killed tab', async ({ page }) => {
  await page.addInitScript(() => {
    // The browser refuses a page-sized canvas, as it does when the device is out of room.
    if (sessionStorage.getItem('refuse') !== '1') return;
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function refusing(...args) {
      return this.width * this.height > 400_000 ? null : getContext.apply(this, args);
    };
  });
  await page.goto('/redact/');
  await open(page);
  expect(await stored(page), 'nothing is remembered while all is well').toBeNull();
  await expect(page.locator('[data-page-copy] canvas'), 'a file that fits keeps every page drawn and makes no soft copies').toHaveCount(0);
  expect(await working(page), 'a file open is noted for this tab').toMatch(/^open:/);

  // Chromium says how much memory it has (an eighth of it, at most 1 GB); this WebKit is an iPhone that does not (512 MB).
  const start = await page.evaluate(() => (navigator.deviceMemory ? Math.min(1024 ** 3, (navigator.deviceMemory * 1024 ** 3) / 8) : 512 * 1024 ** 2));
  await page.reload();
  await open(page);
  expect(await stored(page), 'a reload with a file open is not a killed tab').toBeNull();

  await page.evaluate(() => sessionStorage.setItem('refuse', '1'));
  await page.reload();
  await open(page);
  await expect.poll(() => stored(page), 'one refused page halves the limit').toBe(start / 2);
  const lowered = await stored(page);

  await page.evaluate(() => sessionStorage.removeItem('refuse'));
  await page.reload();
  await open(page);
  expect(await stored(page), 'the next visit keeps the lower limit').toBe(lowered);
});
