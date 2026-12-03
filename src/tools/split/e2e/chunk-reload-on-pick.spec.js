import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// PDK-134: a tab loaded from one build, a later deploy removed the lazy PDF engine chunk (pdf-lib.js), and the
// person picks a PDF on /split/. The open path's catch hands the failure to chunkReload (MEM-38), which reloads
// once onto the current build; the person never sees "may be damaged". The first request for the chunk is the
// removed one (404), later requests get the real file.
test.use({ serviceWorkers: 'block' });

test('a PDF picked after a deploy removed the engine chunk reloads once instead of saying the file is damaged', async ({ page }) => {
  let requests = 0;
  await page.route('**/shared/pdf-lib.js', (route) => {
    if (requests++ === 0) return route.fulfill({ status: 404, body: 'gone' });
    return route.continue();
  });

  const navigations = [];
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigations.push(frame.url()); });

  await page.goto('/split/');
  await waitForIsland(page);
  expect(navigations).toHaveLength(1);

  const buffer = await makePdfBuffer('reload', { pages: 3 });
  const pick = () => page.locator('input[type="file"]').setInputFiles({ name: 'reload.pdf', mimeType: 'application/pdf', buffer });
  const damaged = page.getByText(/may be damaged|could not be read/i);

  const reloaded = page.waitForEvent('framenavigated', { predicate: (frame) => frame === page.mainFrame(), timeout: 15_000 });
  await pick();
  await reloaded;
  expect(navigations).toHaveLength(2);
  expect(requests).toBeGreaterThanOrEqual(1);

  await waitForIsland(page);
  await expect(damaged).toHaveCount(0);
  await pick();
  await expect(page.locator('ul[data-page-grid] > li[data-key]')).toHaveCount(3, { timeout: 30_000 });
  await expect(damaged).toHaveCount(0);
  expect(navigations).toHaveLength(2);
});
