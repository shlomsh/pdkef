import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { openTool } from '../../../../e2e/support/tool.js';

// A book longer than the device has room for keeps only the pages near the view drawn, and a page drawn again after it was
// let go can be marked on its own lines. The unit tests hold the rules; this holds that the real tool wires them together.

const PAGES = 40;
const LAST = PAGES - 1;

async function makeBook() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < PAGES; i += 1) {
    pdf.addPage([595, 842]).drawText(`The one line on page ${i + 1}`, { x: 60, y: 560, size: 24, font });
  }
  return Buffer.from(await pdf.save());
}

const wrapper = (page, index) => page.locator('[data-page-wrapper]').nth(index);
const drawnCount = (page) => page.locator('[data-page-wrapper] canvas').evaluateAll((all) => all.filter((c) => !c.closest('[data-page-copy]')).length);
const showPage = (page, index) => wrapper(page, index).evaluate((el) => el.scrollIntoView({ block: 'start' }));

/** The page is drawn sharp: its text is on its own canvas and no soft copy is over it. */
const isSharp = (page, index) => wrapper(page, index).evaluate((el) => {
  const canvas = el.querySelector('canvas');
  if (!canvas || canvas.closest('[data-page-copy]')) return false;
  const { data } = canvas.getContext('2d').getImageData(0, Math.floor(canvas.height * 0.3), canvas.width, Math.floor(canvas.height * 0.05));
  return data.some((value, i) => i % 4 === 0 && value < 100);
});

test('a book longer than the device has room for draws only the pages near the view, and marks them where their lines are', async ({ page }) => {
  // The browser says this device has a quarter of a gigabyte, so the limit is 32 MB: a few pages of this book.
  await page.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { value: 0.25 }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTool(page, '/highlight-pdf/', { file: { name: 'book.pdf', buffer: await makeBook() }, overlaySelector: '[data-page-overlay]' });
  await expect(page.locator('[data-page-wrapper]')).toHaveCount(PAGES);
  await expect.poll(() => isSharp(page, 0)).toBe(true);
  expect(await drawnCount(page)).toBeLessThan(10);
  const tops = () => page.locator('[data-page-wrapper]').evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top - all[0].getBoundingClientRect().top)));
  const places = await tops();

  // To the end and back: page 1 was let go on the way, and is drawn again.
  await showPage(page, LAST);
  await expect.poll(() => isSharp(page, LAST)).toBe(true);
  await expect.poll(() => drawnCount(page)).toBeLessThan(10);
  expect(await isSharp(page, 0)).toBe(false);
  await showPage(page, 0);
  await expect.poll(() => isSharp(page, 0)).toBe(true);
  expect(await tops()).toEqual(places);

  const box = await wrapper(page, 0).boundingBox();
  const y = box.y + box.height * ((842 - 566) / 842);
  await page.mouse.move(box.x + box.width * 0.11, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, y, { steps: 6 });
  await page.mouse.up();
  const mark = wrapper(page, 0).locator('[data-element-id]');
  await expect(mark).toHaveCount(1);
  const at = await mark.boundingBox();
  expect(at.y).toBeLessThan(y);
  expect(at.y + at.height).toBeGreaterThan(y);
  expect(at.height).toBeLessThan(box.height * 0.06);

  // The mark stays with its page while that page is let go and drawn again.
  await showPage(page, LAST);
  await expect.poll(() => isSharp(page, 0)).toBe(false);
  await showPage(page, 0);
  await expect.poll(() => isSharp(page, 0)).toBe(true);
  await expect(mark).toHaveCount(1);
});
