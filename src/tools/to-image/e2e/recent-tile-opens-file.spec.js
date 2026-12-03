import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* 2026-11-29, the gap left after the blank-page outage: a recent tile only
   moves the tool's pointer and navigates, and PDF to Image restores no draft,
   so the tile landed on an empty dropzone instead of the file the person
   picked. The unit tests prove the intake opens the pointed entry for every
   tool without a restore; this proves the real seam once, through real
   IndexedDB across two page loads: a file handed over from the home page,
   then reopened from its tile. */

test.use({ serviceWorkers: 'block' });

const FILE_NAME = 'recent-to-image.pdf';
const download = (page) => page.locator('[data-rail] [data-rail-pinned] a[data-state]');

test('a recent tile for PDF to Image opens its file', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => new Promise((resolve) => {
    const request = indexedDB.deleteDatabase('pdf-toolkit-workspace');
    request.onsuccess = resolve;
    request.onerror = resolve;
    request.onblocked = resolve;
  }));
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('[data-home-picker]').first().waitFor();

  await page.locator('[data-working-area] input[type="file"]').first().setInputFiles({
    name: FILE_NAME, mimeType: 'application/pdf', buffer: await buildPdf(null, { title: false, pages: 2 }),
  });
  await page.locator('.home-dock a[data-tool="pdf-to-image"][data-fits]').click();
  await page.waitForURL('**/pdf-to-image/');
  await expect(download(page)).toBeVisible();

  await page.goto('/');
  const tile = page.getByRole('button', { name: new RegExp(`Open recent file, ${FILE_NAME.replace('.', '\\.')}`) });
  await expect(tile).toHaveCount(1);
  await tile.click();

  await page.waitForURL('**/pdf-to-image/');
  await waitForIsland(page);
  await expect(download(page)).toBeVisible();
  await expect(page.locator('[data-empty-state]')).toBeHidden();
});
