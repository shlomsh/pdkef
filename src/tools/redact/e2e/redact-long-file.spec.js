import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// PDK-165: a file longer than the device has room for keeps only the pages near the view drawn. One journey through
// everything that reads a drawn page, on a page that was not drawn when the file opened. The unit and browser-project
// tests hold the rules; this holds that the real tool wires them together.

const PAGES = 24;
const LAST = PAGES - 1;
const paper = (index) => [200 + index, 240, 120 + index * 5];

async function makeColouredPdf() {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < PAGES; i += 1) {
    const page = pdf.addPage([595, 842]);
    page.drawRectangle({ x: 0, y: 0, width: 595, height: 842, color: rgb(...paper(i).map((v) => v / 255)) });
    page.drawText(`SECRET ${i + 1}`, { x: 60, y: 560, size: 28, font });
  }
  return Buffer.from(await pdf.save());
}

const area = (page, index) => page.locator('.redact-draw-area').nth(index);
const drawnCount = (page) => page.locator('[data-page-wrapper] canvas').evaluateAll((all) => all.filter((c) => !c.closest('[data-page-copy]')).length);
const showPage = (page, index) => area(page, index).evaluate((el) => el.scrollIntoView({ block: 'start' }));

/** The page's own canvas, sharp, at a ratio of the page; null until it is drawn. */
const pagePixel = (page, index, x = 0.9, y = 0.5) => area(page, index).evaluate((el, at) => {
  const canvas = [...el.querySelectorAll('canvas')].find((c) => !c.closest('[data-page-copy]'));
  if (!canvas?.width || el.querySelector('[data-page-copy] canvas')) return null;
  return [...canvas.getContext('2d').getImageData(canvas.width * at.x, canvas.height * at.y, 1, 1).data].slice(0, 3);
}, { x, y });

const fillOf = (page, index) => area(page, index).locator('.redact-surface').first()
  .evaluate((el) => getComputedStyle(el).backgroundColor.match(/\d+/g).slice(0, 3).map(Number));

test('a file longer than the device has room for works on every page', async ({ page }) => {
  // The browser says this device has a quarter of a gigabyte, so the limit is 32 MB: a few pages of this file.
  await page.addInitScript(() => Object.defineProperty(navigator, 'deviceMemory', { value: 0.25 }));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/redact/');
  await waitForIsland(page);
  await page.locator('input[type=file]').first().setInputFiles({ name: 'long.pdf', mimeType: 'application/pdf', buffer: await makeColouredPdf() });
  await expect.poll(() => pagePixel(page, 0)).toEqual(paper(0));
  expect(await drawnCount(page)).toBeLessThan(8);
  await expect(page.locator('[data-redact-workspace-ready="true"]')).toBeAttached();
  const tops = () => page.locator('[data-page-wrapper]').evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top - all[0].getBoundingClientRect().top)));
  const places = await tops();

  await test.step('a whiteout repeated onto pages not drawn yet is saved in each page\'s own colour', async () => {
    await page.getByRole('toolbar', { name: 'PDF redaction' }).getByRole('button', { name: 'Whiteout', exact: true }).click();
    const at = await area(page, 0).boundingBox();
    await page.mouse.move(at.x + at.width * 0.08, at.y + at.width * 0.4);
    await page.mouse.down();
    await page.mouse.move(at.x + at.width * 0.5, at.y + at.width * 0.5, { steps: 5 });
    await page.mouse.up();
    const box = area(page, 0).locator('[class*="redact-box"]');
    await box.click();
    await page.locator('[data-editor-repeat-every-page]').click();
    await expect(page.locator('[class*="redact-box"]')).toHaveCount(PAGES);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('toolbar', { name: 'PDF redaction' }).getByRole('button', { name: 'Download', exact: true }).click(),
    ]);
    expect(download.suggestedFilename()).toContain('long');
    // The colours the download read are the ones shown, so every page's box now has its page's colour.
    for (const index of [0, 12, LAST]) {
      const fill = await fillOf(page, index);
      fill.forEach((channel, i) => expect(Math.abs(channel - paper(index)[i]), `page ${index + 1}: ${fill}`).toBeLessThanOrEqual(2));
    }
    // A download on a fresh device asks how it went. It opens when the download is done, which on a slow machine is
    // after the steps below have started, and then holds every click: answer it here, as a person would.
    const rating = page.getByRole('dialog', { name: 'How did we do?' });
    await rating.getByRole('button', { name: 'Not now' }).click();
    await expect(rating).toHaveCount(0);
    await page.keyboard.press('Escape');
  });

  await test.step('the last page is drawn when it is reached, and no page moved', async () => {
    await showPage(page, LAST);
    await expect.poll(() => pagePixel(page, LAST)).toEqual(paper(LAST));
    expect(await drawnCount(page)).toBeLessThan(8);
    await expect(area(page, 0).locator('[data-page-copy] canvas')).toHaveCount(1);
    expect(await tops()).toEqual(places);
  });

  await test.step('a page seen before is never blank on the way back', async () => {
    // Page 1 shows its soft copy until its own drawing is done: the copy may only go once the page has painted.
    // (Read from the DOM and the paint event, never from pixels: a pixel read every frame stalls a slow machine.)
    await area(page, 0).evaluate((el) => {
      window.blankFrames = 0;
      let painted = false;
      el.addEventListener('page-painted', () => { painted = true; });
      new MutationObserver(() => {
        if (!painted && !el.querySelector('[data-page-copy] canvas')) window.blankFrames += 1;
      }).observe(el, { childList: true, subtree: true });
    });
    await showPage(page, 0);
    await expect.poll(() => pagePixel(page, 0)).toEqual(paper(0));
    await expect(area(page, 0).locator('[data-page-copy] canvas')).toHaveCount(0);
    expect(await page.evaluate(() => window.blankFrames), 'times page 1 lost its copy before it was drawn').toBe(0);
    expect(await tops()).toEqual(places);
  });

  await test.step('the colour picker and Delete work there', async () => {
    const box = area(page, LAST).locator('[class*="redact-box"]');
    await box.click();
    await box.locator('[data-whiteout-color-eyedropper]').click();
    const at = await area(page, LAST).boundingBox();
    await page.mouse.click(at.x + at.width * 0.9, at.y + at.height * 0.5);
    await expect(box.locator('[data-whiteout-color-auto]')).toHaveAttribute('aria-pressed', 'false');
    await page.keyboard.press('Escape');

    await page.getByRole('toolbar', { name: 'PDF redaction' }).getByRole('button', { name: 'Delete', exact: true }).click();
    const word = area(page, LAST).locator('[class*="delete-candidate"]').first();
    await word.click();
    await expect(page.getByText('Deleted text', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await test.step('full screen scrolls its own way, and pages are drawn there too', async () => {
    await page.getByRole('button', { name: 'Full screen', exact: true }).click();
    // Entering full screen brings back the page that was in view; scroll once it has.
    await expect.poll(async () => { await showPage(page, 5); return pagePixel(page, 5); }).toEqual(paper(5));
    expect(await drawnCount(page)).toBeLessThan(8);
    await page.getByRole('button', { name: /^Exit full screen$/i }).click();
  });

  await test.step('a reload brings the work back', async () => {
    await expect(page.locator('[data-draft-status="saved"]')).toBeAttached();
    await page.reload();
    await waitForIsland(page);
    await expect(page.locator('[class*="redact-box"]')).toHaveCount(PAGES);
    await showPage(page, 14);
    await expect.poll(() => pagePixel(page, 14)).toEqual(paper(14));
    expect(await drawnCount(page)).toBeLessThan(8);
  });
});
