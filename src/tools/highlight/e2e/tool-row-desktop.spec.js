import { test, expect } from '@playwright/test';
import { openTool } from '../../../../e2e/support/tool.js';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { addDriveArrow } from '../../../../e2e/support/driveArrow.js';

/* What is Highlight's own in the strip it shares with Sign and Redact (their common guards are in e2e/tool-toolbars/): the words
   that say what a control is for stay on at the narrowest desktop window, in the fullest row, and its two fills hold over the
   strip's ghost. Rects and the cascade between two sheets only exist in a real browser. */

test.use({ serviceWorkers: 'block' });

test('at 920px with Share and Drive the row is one line, Full screen and Print keep their words, and the two fills hold', async ({ page }) => {
  await page.addInitScript(() => { navigator.canShare = () => true; navigator.share = async () => {}; });
  await page.setViewportSize({ width: 920, height: 900 });
  const buffer = await makePdfBuffer(null, { title: false, lines: [{ text: 'A line of text', y: 700 }] });
  await openTool(page, '/highlight-pdf/', { file: { name: 'row.pdf', buffer }, overlaySelector: '[data-page-overlay]' });
  await addDriveArrow(page);

  const row = await page.evaluate(() => {
    const bar = document.querySelector('[data-editor-toolbar]');
    const centres = [...bar.children].map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; });
    const word = (text) => [...bar.querySelectorAll('span')].find((s) => s.textContent === text).getBoundingClientRect().width;
    const token = (name) => { const probe = document.createElement('i'); probe.style.background = `var(${name})`; document.body.append(probe); const c = getComputedStyle(probe).backgroundColor; probe.remove(); return c; };
    const fill = (selector) => getComputedStyle(bar.querySelector(selector)).backgroundColor;
    return {
      spread: Math.max(...centres) - Math.min(...centres),
      words: [word('Full screen'), word('Print with notes')],
      fills: { marker: fill('[data-armed]'), fullscreen: fill('[data-fullscreen-button]') },
      tokens: { marker: token('--color-primary'), fullscreen: token('--color-paper') },
    };
  });
  expect(row.spread).toBeLessThanOrEqual(1.5);
  for (const width of row.words) expect(width).toBeGreaterThan(40);
  expect(row.fills).toEqual(row.tokens);
});

/* The menu lays its own classes over the shared menu's, and the bundler orders those two sheets differently from the dev server. */
test('each Print choice has its icon on the line of its name, and the menu keeps its corners', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const buffer = await makePdfBuffer(null, { title: false, lines: [{ text: 'A line of text', y: 700 }] });
  await openTool(page, '/highlight-pdf/', { file: { name: 'row.pdf', buffer }, overlaySelector: '[data-page-overlay]' });
  await page.locator('[data-print] > button').click();
  const menu = page.getByRole('menu', { name: 'Print with notes' });
  await expect(menu).toBeVisible();
  const look = await menu.evaluate((el) => ({
    radius: getComputedStyle(el).borderTopLeftRadius,
    offsets: [...el.querySelectorAll('[role="menuitem"]')].map((item) => {
      const mid = (node) => { const r = node.getBoundingClientRect(); return r.top + r.height / 2; };
      return Math.abs(mid(item.querySelector('svg')) - mid(item.querySelector('[data-print-name]')));
    }),
  }));
  expect(look.radius).toBe('12px');
  expect(look.offsets).toHaveLength(2);
  for (const offset of look.offsets) expect(offset).toBeLessThanOrEqual(2);
});
