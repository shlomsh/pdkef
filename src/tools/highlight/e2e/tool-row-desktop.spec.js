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
      fills: { marker: fill('[data-armed]'), badge: getComputedStyle(bar.querySelector('[data-marker-dot]').parentElement).backgroundColor, fullscreen: fill('[data-fullscreen-button]') },
      // The dot is see-through like the ink, so it lies on white: straight on the teal a yellow marker read green.
      tokens: { marker: token('--color-primary'), badge: token('--color-surface'), fullscreen: token('--color-paper') },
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
  // A fine pointer opens it by resting on the button, so its hairline has to hold under the pointer.
  const button = page.locator('[data-print] > button');
  await button.hover();
  const tint = await page.evaluate(() => { const probe = document.createElement('i'); probe.style.color = 'var(--color-primary-tint)'; document.body.append(probe); const c = getComputedStyle(probe).color; probe.remove(); return c; });
  await expect(button).toHaveCSS('border-top-color', tint);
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

/* Filled, outlined and plain controls stand side by side here, so a step of 2 px between them shows. */
test('the desktop row is one height on whole pixels, every icon stands the same distance from its word, and the card is even', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const buffer = await makePdfBuffer(null, { title: false, lines: [{ text: 'A line of text', y: 700 }] });
  await openTool(page, '/highlight-pdf/', { file: { name: 'row.pdf', buffer }, overlaySelector: '[data-page-overlay]' });
  const look = await page.evaluate(() => {
    const card = document.querySelector('[data-tool-shell]').getBoundingClientRect();
    const buttons = [...document.querySelectorAll('[data-editor-toolbar] > button, [data-editor-toolbar] > * > button')];
    const inkRight = (button) => Math.max(...[...button.querySelectorAll('svg:first-of-type path, svg:first-of-type line, svg:first-of-type polyline, svg:first-of-type circle, [data-marker-dot]')]
      .filter((el) => !el.closest('svg')?.matches('[class*="chevron"]')).map((el) => el.getBoundingClientRect().right));
    const words = buttons.map((b) => ({ b, word: [...b.querySelectorAll('span')].at(-1) })).filter(({ word }) => word.getBoundingClientRect().width > 2);
    const feedback = document.querySelector('[data-feedback-button]').getBoundingClientRect();
    const last = buttons.at(-1).getBoundingClientRect();
    return {
      heights: [...new Set(buttons.map((b) => b.getBoundingClientRect().height))],
      tops: [...new Set(buttons.map((b) => b.getBoundingClientRect().top - card.top))],
      gaps: words.map(({ b, word }) => word.getBoundingClientRect().left - inkRight(b)),
      insets: [feedback.top - card.top, card.right - feedback.right, card.right - last.right, card.bottom - last.bottom],
    };
  });
  expect(look.heights).toEqual([40]);
  expect(look.tops).toHaveLength(1);
  expect(look.tops[0] % 1).toBe(0);
  expect(Math.max(...look.gaps) - Math.min(...look.gaps)).toBeLessThanOrEqual(2);
  expect(new Set(look.insets.map(Math.round)).size, `insets ${look.insets}`).toBe(1);
});
