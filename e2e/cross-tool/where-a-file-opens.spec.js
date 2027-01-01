import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { openTool } from '../support/tool.js';

// Where the reader is when a document comes on screen (PDK-308). A file that replaces another opens at its first page, and a
// reload comes back to the page being read. Left alone, the browser puts the scroll at the end of what is there before the
// pages are: the ratings, or the footer.

async function makePdf(name, pages) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i += 1) pdf.addPage([595, 842]).drawText(`${name} ${i + 1}`, { x: 60, y: 700, size: 24, font });
  return { name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}

for (const route of ['/highlight-pdf/', '/redact/', '/sign/']) {
  test(`${route} opens a replacing file at its first page`, async ({ page }) => {
    await openTool(page, route, { file: await makePdf('first', 14), overlaySelector: '[data-page-wrapper]' });
    await expect(page.locator('[data-page-wrapper]')).toHaveCount(14);
    await page.locator('[data-page-wrapper]').nth(12).evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(5000);

    const chooser = page.waitForEvent('filechooser');
    if (route === '/redact/') await page.getByRole('button', { name: 'Next file' }).click(); // asks nothing first
    else {
      await page.getByRole('button', { name: /^Replace/ }).first().click();
      await page.getByRole('dialog', { name: 'Open a different file?' }).getByRole('button', { name: 'Choose a file' }).click();
    }
    await (await chooser).setFiles(await makePdf('second', 9));
    await expect(page.locator('[data-page-wrapper]')).toHaveCount(9);
    await expect(page.locator('[data-page-wrapper]').first()).toBeInViewport({ ratio: 0.1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
  test(`${route} comes back to the page being read after a reload`, async ({ page }) => {
    await openTool(page, route, { file: await makePdf('book', 14), overlaySelector: '[data-page-wrapper]' });
    const wrappers = page.locator('[data-page-wrapper]');
    await expect(wrappers).toHaveCount(14);
    await wrappers.nth(9).evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
    const top = () => wrappers.nth(9).evaluate((el) => Math.round(el.getBoundingClientRect().top));
    /** The farthest page 10 strays from `from` in the next `ms`: the browser tries its own old place again while the page grows. */
    const strays = (from, ms) => wrappers.nth(9).evaluate((el, [at, wait]) => new Promise((resolve) => {
      const start = performance.now();
      let most = 0;
      const look = () => {
        most = Math.max(most, Math.abs(el.getBoundingClientRect().top - at));
        if (performance.now() - start < wait) requestAnimationFrame(look);
        else resolve(Math.round(most));
      };
      look();
    }), [from, ms]);
    await expect.poll(async () => strays(await top(), 400)).toBe(0);
    const before = await top();

    await page.reload();
    await expect(wrappers).toHaveCount(14);
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(2);
    expect(await strays(before, 1500)).toBeLessThanOrEqual(2);
  });
}

// Laid out at another size first, the page the reader is on moves far away when the size is put right (seen on an iPhone,
// where a flick in between ended twenty pages on), and every page near it is drawn twice.
for (const route of ['/highlight-pdf/', '/redact/', '/sign/']) {
  test(`${route} shows its pages at their final width from the start, picked or reloaded`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.addInitScript(() => {
      window.pageWidths = new Set();
      const look = () => {
        const first = document.querySelector('[data-page-wrapper]');
        if (first) window.pageWidths.add(Math.round(first.getBoundingClientRect().width));
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await openTool(page, route, { file: await makePdf('book', 14), overlaySelector: '[data-page-wrapper] canvas' });
    const drawn = () => page.locator('[data-page-wrapper] canvas').first().evaluate((canvas) => canvas.width);
    await expect.poll(drawn).toBeGreaterThan(300);
    expect(await page.evaluate(() => [...window.pageWidths]), 'picked').toHaveLength(1);
    await page.evaluate(() => window.scrollBy(0, 2500));
    await page.reload();
    await expect.poll(drawn).toBeGreaterThan(300);
    expect(await page.evaluate(() => [...window.pageWidths]), 'reloaded').toHaveLength(1);
  });
}
