import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { openTool } from '../support/tool.js';

// A file that replaces one the reader was deep in opens at its first page. The old pages leave before the new ones are
// there, and the browser then keeps the scroll at the end of what is left: the ratings, or the footer.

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

    await page.getByRole('button', { name: /^Replace/ }).first().click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('dialog', { name: 'Open a different file?' }).getByRole('button', { name: 'Choose a file' }).click();
    await (await chooser).setFiles(await makePdf('second', 9));
    await expect(page.locator('[data-page-wrapper]')).toHaveCount(9);
    await expect(page.locator('[data-page-wrapper]').first()).toBeInViewport({ ratio: 0.1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
}
