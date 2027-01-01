import { test, expect, devices } from '@playwright/test';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { openTool } from '../../../../e2e/support/tool.js';
import { tapOnce } from '../../../../e2e/support/touch.js';
import { enterFullscreen } from './fullscreen.js';

// PDK-307: the page handle on a phone, where the window scrolls under a bar that stays. The unit tests hold the rules;
// this holds what needs real layout: the page lands under the bar, and a line under the resting handle can still be marked.

const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7'];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

const PAGES = 60;

async function makeBook() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < PAGES; i += 1) pdf.addPage([595, 842]).drawText(`Page ${i + 1}`, { x: 60, y: 700, size: 24, font });
  return Buffer.from(await pdf.save());
}

test('one drag reaches the end of a long book and back, and each page stops under the bar', async ({ page }) => {
  await openTool(page, '/highlight-pdf/', { file: { name: 'book.pdf', buffer: await makeBook() }, overlaySelector: '[data-page-overlay]' });
  await expect(page.locator('[data-page-wrapper]')).toHaveCount(PAGES);
  const track = page.locator('[data-page-handle]');
  const handle = page.getByRole('slider', { name: 'Go to page' });
  await expect(track).toHaveCSS('opacity', '0');

  await page.evaluate(() => document.querySelectorAll('[data-editor-page-card]')[2].scrollIntoView());
  await expect(track).toHaveCSS('opacity', '1');
  const drag = async (toY) => {
    const at = await handle.boundingBox();
    // A thumb that comes down beside the handle and above it has it all the same: on the phone it was hard to hit.
    const from = { x: viewport.width - 46, y: at.y + at.height / 2 - 38 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, toY, { steps: 8 });
    await expect(track.getByText(/^Page \d+ of 60$/)).toBeVisible();
    await page.mouse.up();
  };
  /** How far a page's card stands below the bar above the pages. */
  const underBar = (index) => page.evaluate((i) => {
    const bar = document.querySelector('[data-fullscreen-site] [data-tool-shell]').getBoundingClientRect();
    return Math.round(document.querySelectorAll('[data-editor-page-card]')[i].getBoundingClientRect().top - bar.bottom);
  }, index);

  const seen = await handle.locator('svg').locator('..').boundingBox();
  expect(seen.width, 'the handle a person sees').toBeGreaterThanOrEqual(36);
  expect(viewport.width - seen.x - seen.width, 'clear of the edge, where Safari takes its own swipe').toBeGreaterThanOrEqual(8);

  await drag(viewport.height + 50);
  await expect(handle).toHaveAttribute('aria-valuetext', 'Page 60 of 60');
  await expect.poll(() => underBar(PAGES - 1)).toBe(8);
  await drag(0);
  await expect(handle).toHaveAttribute('aria-valuetext', 'Page 1 of 60');
  // On page 1 the bar stands in its own place in the page, right above it.
  await expect.poll(() => underBar(0)).toBe(0);

  // At rest it takes no press: what is under it is the page again.
  await expect(track).toHaveCSS('opacity', '0');
  const spot = await handle.evaluate((el) => { const r = el.getBoundingClientRect(); return !el.contains(document.elementFromPoint(r.right - 10, r.top + r.height / 2)); });
  expect(spot).toBe(true);
});

// It takes a press around what is seen of it, and back on page 1 in full screen the page's own button is right there.
test('a tap on the middle of a page\'s Rotate is not taken by the handle beside it', async ({ page }) => {
  await openTool(page, '/highlight-pdf/', { file: { name: 'book.pdf', buffer: await makeBook() }, overlaySelector: '[data-page-overlay]' });
  await enterFullscreen(page, 'tap');
  const first = page.locator('[data-page-wrapper]').first();
  const rotate = page.locator('[data-editor-page-card]').first().getByRole('button', { name: /rotate/i });
  const scroll = (top) => page.locator('[data-page-handle]').evaluate((track, to) => {
    const pages = document.querySelector('[data-page-wrapper]');
    for (let box = pages.parentElement; box; box = box.parentElement) if (box.scrollHeight > box.clientHeight + 1000) { box.scrollTop = to; return; }
  }, top);
  const upright = await first.boundingBox();
  expect(upright.height).toBeGreaterThan(upright.width);

  await scroll(3000);
  await expect(page.locator('[data-page-handle]')).toHaveAttribute('data-shown', '');
  await scroll(0);
  const at = await rotate.boundingBox();
  const middle = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  // The handle has come back beside it, and still shows.
  const handle = page.getByRole('slider', { name: 'Go to page' });
  await expect.poll(async () => { const box = await handle.boundingBox(); return box.y <= middle.y && box.y + box.height >= middle.y; }).toBe(true);
  await expect(page.locator('[data-page-handle]')).toHaveAttribute('data-shown', '');
  await tapOnce(page, middle);
  await expect.poll(async () => { const now = await first.boundingBox(); return now.width > now.height; }).toBe(true);
});
