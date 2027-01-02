import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* The desktop rail caps its height at the first screen and pins Download at
   its end. In a 1030x808 window (2026-11-29) To Image's options outgrew the
   cap, nothing scrolled, and Pages and the Include all / Skip all / Invert
   row were drawn over Download. Only a real window shows the cap. */

async function openTwoPages(page) {
  await page.goto('/pdf-to-image/');
  await waitForIsland(page);
  await page.locator('input[type="file"]').setInputFiles({
    name: 'two-pages.pdf',
    mimeType: 'application/pdf',
    buffer: await buildPdf(null, { title: false, pages: 2 }),
  });
  await page.locator('[data-rail] [data-rail-pinned] a[data-state]').waitFor();
}

const railScroll = (page) => page.locator('[data-rail] [class*="rail-scroll"]');

test('a short window: the options scroll, and Invert is reached above Download', async ({ page }) => {
  await page.setViewportSize({ width: 1030, height: 720 });
  await openTwoPages(page);

  const invert = page.locator('[data-rail]').getByRole('button', { name: 'Invert', exact: true });
  await invert.scrollIntoViewIfNeeded();
  const [invertBox, downloadBox] = await Promise.all([
    invert.boundingBox(),
    page.locator('[data-rail] [data-rail-pinned] a[data-state]').boundingBox(),
  ]);
  if (!invertBox || !downloadBox) throw new Error('Invert or Download has no bounding box');
  expect(invertBox.y + invertBox.height).toBeLessThanOrEqual(downloadBox.y);
  // Whatever is under Invert's centre is Invert itself, not something drawn over it.
  const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.textContent?.trim(), [
    invertBox.x + invertBox.width / 2,
    invertBox.y + invertBox.height / 2,
  ]);
  expect(hit).toBe('Invert');
});

test('a window the options fit: the rail has nothing to scroll', async ({ page }) => {
  // The buttons' 44px hit area reaches 4px past the last row; it once left a 2px scroll at 1030x808.
  // A tall window, so a wider system font wrapping a note one more line still fits.
  await page.setViewportSize({ width: 1030, height: 1000 });
  await openTwoPages(page);

  const range = await railScroll(page).evaluate((el) => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth]);
  expect(range).toEqual([0, 0]);
});
