import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../support/pdf.js';
import { waitForIsland } from '../support/tool.js';

// PDK-309: with saved work the page hides its file box until the tool's code runs, so a tool script that never
// loaded left a title and nothing else, for good. Around a release that happened to a person coming back.

test.use({ serviceWorkers: 'block' });

const SCRIPT = '**/shared/highlight-tool.js*';

async function openSaved(page) {
  await page.goto('/highlight-pdf/');
  await waitForIsland(page);
  await page.locator('#app input[type="file"]').first().setInputFiles({ name: 'kept.pdf', mimeType: 'application/pdf', buffer: await makePdfBuffer('kept', { pages: 2 }) });
  await expect(page.locator('[data-page-wrapper]')).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pdf-toolkit:workspace:recent-files'))).toContain('kept.pdf');
}

test('saved work whose tool does not load reloads once, then says so, and Try again brings the work back', async ({ page }) => {
  await openSaved(page);

  await page.route(SCRIPT, (route) => route.fulfill({ status: 404, body: '' }));
  let loads = 0;
  page.on('load', () => { loads += 1; });
  await page.reload();
  const notice = page.locator('#app').getByRole('alert');
  await expect(notice).toContainText("This tool hasn't loaded yet.", { timeout: 15_000 });
  await expect(notice).toContainText('Your work is still saved on this device.');
  expect(loads, 'the reload asked for, and one by itself').toBe(2);

  await page.unroute(SCRIPT);
  await notice.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('[data-page-wrapper]')).toHaveCount(2);
  await expect(notice).toHaveCount(0);
});

// The page also keeps this area out of paint while saved work restores, and lays it out another way on a desktop:
// only a browser shows either.
for (const width of [390, 1280]) {
  test(`saved work whose tool hangs says so where it can be seen, until the tool loads, ${width}px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await openSaved(page);
    await page.clock.install();
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(SCRIPT, async (route) => { await held; await route.continue(); });
    await page.reload({ waitUntil: 'commit' });
    await page.locator('#tool-stage-end').waitFor({ state: 'attached' });
    const notice = page.locator('#app').getByRole('alert');
    await page.clock.runFor(8_500);
    await expect(notice).toBeVisible();
    const [box, app] = [await notice.boundingBox(), await page.locator('#app').boundingBox()];
    expect(box.width, 'as wide as the tool, not a strip').toBeCloseTo(app.width, 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'nothing beside it').toBeLessThanOrEqual(width);
    release();
    await expect(page.locator('[data-page-wrapper]')).toHaveCount(2);
    await expect(notice).toHaveCount(0);
  });
}
