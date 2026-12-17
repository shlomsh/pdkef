import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// PDK-158: a code file fails to load right after a PDF is picked on /redact/, and the page reloads onto the
// current build (chunkReload.ts). Before, the pick was stored only once pdf.js had opened it, so the reloaded
// page came back empty. Now the flush that runs before the reload carries the file as an unopened hand-off and
// the reloaded page opens it by itself, with no second pick. Only a real reload shows this: the flush, the
// navigation and the hand-off intake on a fresh page. The pdf.js wrapper is the chunk fetched right after a pick, and
// its first response is cut in half: the 17 Dec production shape, a SyntaxError the browser keeps for that URL, so the
// open fails on this page (a 404 is retried at once and opens). Vite's own preload error starts the reload.
test.use({ serviceWorkers: 'block' });

test('a PDF whose open hits a broken code file is open again after the reload, without a second pick', async ({ page }) => {
  let requests = 0;
  await page.route('**/shared/pdf.js', async (route) => {
    if (requests++ > 0) return route.continue();
    // Half the file, as a dropped connection leaves it: a SyntaxError the browser keeps for that URL, so no retry on this page loads it.
    const response = await route.fetch();
    const body = await response.body();
    return route.fulfill({ response, body: body.subarray(0, body.length >> 1) });
  });

  const navigations = [];
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations.push(frame.url()); });

  await page.goto('/redact/');
  await waitForIsland(page);
  expect(navigations).toHaveLength(1);

  const buffer = await makePdfBuffer('carried', { pages: 1 });
  const reloaded = page.waitForEvent('framenavigated', { predicate: (frame) => frame === page.mainFrame(), timeout: 15_000 });
  await page.locator('input[type="file"]').first().setInputFiles({ name: 'carried-contract.pdf', mimeType: 'application/pdf', buffer });
  await reloaded;
  expect(navigations).toHaveLength(2);

  await waitForIsland(page);
  await expect(page.locator('.redact-draw-area').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('carried-contract.pdf').first()).toBeVisible();
  // Opened, so now (and only now) it goes on the device as a recent file; the write lands just after the open.
  const stored = () => page.evaluate(() => Object.keys(localStorage).filter((k) => (localStorage.getItem(k) ?? '').includes('carried-contract.pdf')).length);
  await expect.poll(stored, { timeout: 10_000 }).toBeGreaterThan(0);
  expect(navigations).toHaveLength(2);
});
