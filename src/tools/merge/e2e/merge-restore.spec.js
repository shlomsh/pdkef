import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* MERGE-13: a merge survives a crash. `useMergeDraft.ts` and
   `MergeDraftPersistence.tsx` were wired into PdfMergeTool.tsx by another
   lane partway through this same wave (they were not yet imported when this
   spec was first drafted); re-run against the rebuilt app confirmed the
   "Draft saved" chip and restore now work, so this is the real guard, not a
   `test.fixme`. Fetches more than one dynamically-served asset across the
   reload, so service workers are blocked (docs/troubleshooting.md).

   Direction A (2026-09-13): the page grid is `ul[class*="grid"]` (not
   `strip`), its cells are `li[data-key]` (unchanged), and there is no
   `[data-tool-shell]` on Merge any more (`hideIdentity`) - the identity
   check below reads the document heading instead, which is what survives a
   restore in its place. */
test.use({ serviceWorkers: 'block' });

const makePdfBuffer = (label) => buildPdf(label, { pages: 2 });

test('a file set and a page rotation survive closing and reopening the tab', async ({ page, context }) => {
  await page.goto('/merge/');
  await waitForIsland(page);

  const files = await Promise.all(['one.pdf', 'two.pdf'].map(async (name) => ({
    name,
    mimeType: 'application/pdf',
    buffer: await makePdfBuffer(name),
  })));
  await page.locator('input[type="file"]').setInputFiles(files);

  const grid = page.locator('ul[class*="grid"]');
  const firstCard = grid.locator('> li[data-key]').first();
  await expect(firstCard).toBeVisible({ timeout: 10_000 });
  await firstCard.hover();
  await firstCard.getByRole('button', { name: /^Rotate page/ }).click({ force: true });
  await expect(firstCard).toHaveAttribute('data-rotation', '90');

  // The rail's draft status line, its own end-aligned row since the
  // 2026-09-13 rail reorder (previously beside Add files / Clear all in
  // `.quiet-row`, before that a `.draft-chip`).
  await expect(page.locator('[class*="draft-status-row"]', { hasText: 'Draft saved' })).toBeVisible({ timeout: 10_000 });

  // MERGE-11 (Shlomi's WYSIWYG rebuild): the heading's name is its own
  // element now (the editable output file name, class `name` since the
  // bordered-input rebuild dropped `name-text`/`name-button`), so this
  // compares that directly rather than slicing the whole heading's innerText
  // on "·" - the heading is a flex row of several elements now, and
  // innerText inserts a line break between flex items.
  const nameBefore = await page.locator('#page-grid-heading [class*="name"]').first().innerText();

  await page.close();
  const restored = await context.newPage();
  await restored.goto('/merge/');
  await waitForIsland(restored);

  await expect(restored.locator('ul[class*="file-list"] > li[class*="file-row"]')).toHaveCount(2);
  const restoredGrid = restored.locator('ul[class*="grid"]');
  const restoredFirstCard = restoredGrid.locator('> li[data-key]').first();
  await expect(restoredFirstCard).toHaveAttribute('data-rotation', '90');
  // "merged_one" - the same automatic output name, not the rotation-
  // carrying card count, so this only proves the restore re-mounted the same
  // shape of document, not that the rotation is unique to it.
  await expect(restored.locator('#page-grid-heading [class*="name"]').first()).toHaveText(nameBefore);
});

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
