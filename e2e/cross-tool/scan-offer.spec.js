import { test, expect } from '@playwright/test';
import { openTool } from '../support/tool.js';
import { scanPdf } from '../support/scanPdf.js';

// PE-07: Highlight offers Scan once, the first time a crooked scan opens, and the file really arrives in Scan.
// The page has to be a picture of a sheet, and only a real browser draws it and runs the check, so jsdom cannot prove this.

test.use({ serviceWorkers: 'block' });

const offer = (page) => page.locator('[data-scan-offer]');
const CHECK_MS = 20_000;

/** Waits for the silent check on this page to answer `outcome`, so that "no line" proves something. */
async function checkAnswers(page, outcome) {
  await expect(page.locator(`[data-scan-check="${outcome}"]`)).toHaveCount(1, { timeout: CHECK_MS });
}

test('a crooked scan is offered Scan once, and Straighten carries the file there', async ({ page }) => {
  await page.goto('/highlight-pdf/');
  const buffer = await scanPdf(page, 3);
  const file = { name: 'crooked.pdf', buffer };
  await openTool(page, '/highlight-pdf/', { file, overlaySelector: '[data-page-overlay]' });
  const before = await page.locator('[data-page-overlay]').first().boundingBox();
  await expect(offer(page)).toContainText('This scan leans a little.', { timeout: CHECK_MS });
  await expect(offer(page)).toBeInViewport({ ratio: 1 });
  expect(await page.locator('[data-page-overlay]').first().boundingBox()).toEqual(before);

  await offer(page).getByRole('button', { name: 'Straighten' }).click();
  await page.waitForURL('**/scan-to-pdf/');
  await expect(page.locator('[data-table-page]')).toHaveCount(1, { timeout: 30_000 });

  // PE-09: the straightened copy comes back to Highlight and reads as straight, so the line never offers it twice.
  await page.getByRole('button', { name: 'Highlight', exact: false }).first().click({ timeout: 30_000 });
  await page.waitForURL('**/highlight-pdf/');
  await page.locator('[data-page-overlay]').first().waitFor({ timeout: 30_000 });
  await checkAnswers(page, 'straight');
  await expect(offer(page)).toHaveCount(0);
});

test('the offer does not come back for a file that has had it', async ({ page }) => {
  await page.goto('/highlight-pdf/');
  const file = { name: 'crooked.pdf', buffer: await scanPdf(page, 3) };
  await openTool(page, '/highlight-pdf/', { file, overlaySelector: '[data-page-overlay]' });
  await offer(page).getByRole('button', { name: 'Keep as is' }).click({ timeout: CHECK_MS });
  await expect(offer(page)).toHaveCount(0);
  await page.reload();
  await page.locator('[data-page-overlay]').first().waitFor();
  await checkAnswers(page, 'lean');
  await expect(offer(page)).toHaveCount(0);
});

test('a scan with hidden text is offered too, and the first mark takes the line away', async ({ page }) => {
  await page.goto('/highlight-pdf/');
  const file = { name: 'with-text.pdf', buffer: await scanPdf(page, 3, 'Recognised text on the scanned page') };
  await openTool(page, '/highlight-pdf/', { file, overlaySelector: '[data-page-overlay]' });
  await expect(offer(page)).toHaveCount(1, { timeout: CHECK_MS });

  const box = await page.locator('[data-page-overlay]').first().boundingBox();
  const y = box.y + box.height * ((840 - 786) / 840);
  await page.mouse.move(box.x + box.width * (64 / 600), y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * (300 / 600), y, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('[data-page-overlay] [data-element-id]')).toHaveCount(1);
  await expect(offer(page)).toHaveCount(0);
});
