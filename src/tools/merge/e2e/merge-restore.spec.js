import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* The output name in the document heading. MERGE-13's restore guard is
   merge-saved-work-restore-acceptance.spec.js. */
const makePdfBuffer = (label) => buildPdf(label, { pages: 2 });

/* MERGE-11: below 768px the name wraps onto a second line rather than
   truncating with an ellipsis - a real layout fact, jsdom cannot lay out
   text at all. */
// The locked phone header (docs/merge-phone-header.md, 2026-12-17) replaced
// MERGE-11's wrap: the name takes one line beside Download, with an ellipsis.
test('a long output name takes one line at 375px, beside Download', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/merge/');
  await waitForIsland(page);

  const files = await Promise.all(['A rather long invoice file name for the wrap check.pdf', 'second.pdf'].map(async (name) => ({
    name,
    mimeType: 'application/pdf',
    buffer: await makePdfBuffer(name),
  })));
  await page.locator('input[type="file"]').setInputFiles(files);

  const name = page.locator('#page-grid-heading [class*="name"]').first();
  await expect(name).toBeVisible({ timeout: 10_000 });
  const lineCount = await name.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    // One rect per span (the name cuts into a head and a tail), a pixel or
    // two apart; a second line would start a line-height lower.
    const tops = Array.from(range.getClientRects(), (rect) => rect.top);
    return Math.max(...tops) - Math.min(...tops) < 8 ? 1 : 2;
  });
  expect(lineCount).toBe(1);
  const nameBox = await name.boundingBox();
  const download = await page.locator('[data-chip-download] [data-quiet-download]').boundingBox();
  if (!nameBox || !download) throw new Error('Name or Download has no box');
  expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(download.x);
  expect(Math.abs((nameBox.y + nameBox.height / 2) - (download.y + download.height / 2))).toBeLessThan(12);
});
