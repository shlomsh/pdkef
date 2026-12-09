import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* Page drag in a right-to-left grid (/he/merge/, 2026-12-09), with /merge/
   as the left-to-right control. SortableJS
   1.15.7 decided "past the last page" and "before the first page" with
   left-to-right geometry, so in RTL the drop slot jumped to the start or
   the end of the list while the pointer was over the pages in between, and
   never opened between two neighbours. Our sortablejs patch (patches/)
   mirrors those checks for an RTL container. This drives a real mouse and
   reads the slot's place mid-drag, which jsdom cannot. */

test.use({ viewport: { width: 1280, height: 900 } });

function cells(page) {
  return page.locator('ul[class*="grid"] > li[data-key]');
}

/** The pages in DOM (reading) order mid-drag, the slot written as `_X_`;
 * Sortable's floating clone is left out. */
async function slotOrder(page) {
  return page.evaluate(() => [...document.querySelectorAll('ul[class*="grid"] > li[data-key]')]
    .filter((li) => !li.classList.contains('sortable-fallback'))
    .map((li) => {
      const name = (li.getAttribute('aria-label') || '').match(/page-(\w)\.pdf/)?.[1] ?? '?';
      return /is-ghost/.test(li.className) ? `_${name}_` : name;
    })
    .join(' '));
}

const DIRECTIONS = [{ route: '/he/merge/', rtl: true }, { route: '/merge/', rtl: false }];

for (const { route, rtl } of DIRECTIONS) test(`${route}: the drop slot opens between the pages under the pointer, and past the last page at the end`, async ({ page }) => {
  await page.goto(route);
  await waitForIsland(page);
  const files = await Promise.all(['A', 'B', 'C', 'D'].map(async (label) => ({
    name: `page-${label}.pdf`,
    mimeType: 'application/pdf',
    buffer: await makePdfBuffer(label, { pages: 1 }),
  })));
  await page.locator('input[type="file"]').setInputFiles(files);
  await expect(cells(page)).toHaveCount(4);
  await expect(page.locator('ul[class*="grid"][data-fit-settled]')).toBeVisible();

  const boxes = await Promise.all([0, 1, 2, 3].map(async (i) => {
    const box = await cells(page).nth(i).boundingBox();
    if (!box) throw new Error(`page ${i} has no box`);
    return box;
  }));
  // RTL: the first page is on the right; LTR: on the left.
  expect(boxes[0].x > boxes[3].x).toBe(rtl);
  const y = boxes[0].y + boxes[0].height / 2;
  const centre = (box) => box.x + box.width / 2;

  await page.mouse.move(centre(boxes[0]), y);
  await page.mouse.down();

  // Over C's centre: the slot sits where C was, A B C shifting up one.
  await page.mouse.move(centre(boxes[2]), y, { steps: 25 });
  await expect.poll(() => slotOrder(page)).toBe('B C _A_ D');

  // Into the empty grid beyond the last page (to its left in RTL): the end.
  await page.mouse.move(rtl ? boxes[3].x - 40 : boxes[3].x + boxes[3].width + 40, y, { steps: 10 });
  await expect.poll(() => slotOrder(page)).toBe('B C D _A_');

  // Back over B: the slot follows, it does not jump to either end.
  await page.mouse.move(centre(boxes[1]), y, { steps: 25 });
  await expect.poll(() => slotOrder(page)).toBe('B _A_ C D');

  await page.mouse.up();
  await expect.poll(() => slotOrder(page)).toBe('B A C D');
});
