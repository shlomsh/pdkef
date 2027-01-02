import { test, expect } from '@playwright/test';
import { openTool } from '../../../../e2e/support/tool.js';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { expectControlsSized } from '../../../../e2e/support/layout.js';

/* READ-04: Highlight's phone row is six controls on one line (seven with Share), Full screen among them and Print left to full
   screen. Sign's phone rule sizes the label font from --controls-per-row, which defaulted to 4 here: labels wrapped badly and
   "Download" clipped on a 402px phone. The row declares its own count so each label stays readable and inside its button, and
   the file line above holds the name and the whole swipe hint. */

test.use({ serviceWorkers: 'block', hasTouch: true, isMobile: true });

for (const size of [{ width: 402, height: 874 }, { width: 375, height: 812 }]) {
  test(`phone tool row at ${size.width}px: readable labels inside their buttons, one row`, async ({ page }) => {
    await page.setViewportSize(size);
    const source = await makePdfBuffer(null, { title: false, lines: [{ text: 'A line of text', y: 700 }] });
    await openTool(page, '/highlight-pdf/', { file: { name: 'row.pdf', buffer: source }, overlaySelector: '[data-page-overlay]' });

    const rows = await page.evaluate(() => {
      const bar = document.querySelector('[data-editor-toolbar]');
      return [...bar.children]
        .filter((b) => b.getClientRects().length)
        .map((b) => {
          const label = b.querySelector('span:last-child');
          const lh = parseFloat(getComputedStyle(label).lineHeight);
          return {
            text: label.textContent,
            top: Math.round(b.getBoundingClientRect().top),
            label: label.scrollWidth,
            button: b.clientWidth,
            lines: Math.round(label.getBoundingClientRect().height / lh),
            font: parseFloat(getComputedStyle(label).fontSize),
          };
        });
    });
    console.log(size.width, JSON.stringify(rows));
    expect(rows.length).toBe(6);
    for (const r of rows) {
      expect(r.font, `${r.text} font size`).toBeGreaterThanOrEqual(8);
      expect(r.label, `${r.text} fits its button`).toBeLessThanOrEqual(r.button);
      expect(r.lines, `${r.text} line count`).toBeLessThanOrEqual(r.text === 'Full screen' ? 2 : 1);
    }
    expect(new Set(rows.map((r) => r.top)).size).toBe(1);
    const bar = page.locator('[data-editor-toolbar]');
    await expectControlsSized(bar, { selector: ':scope > *', minWidth: 44, minHeight: 44 });
    await expectControlsSized(bar, { selector: 'svg', minWidth: 8, minHeight: 8 });

    expect(rows.map((r) => r.text)).toEqual(['Marker', 'Undo', 'Redo', 'Full screen', 'Replace', 'Download']);

    const line = await page.evaluate(() => {
      const words = document.querySelector('[data-pen-hint] > span:last-child');
      return { needs: words.scrollWidth, has: words.clientWidth, name: document.querySelector('[data-file-identity]').firstElementChild.getBoundingClientRect().width };
    });
    expect(line.needs, 'the swipe hint is whole').toBeLessThanOrEqual(line.has);
    expect(line.name, 'the file name keeps its floor').toBeGreaterThanOrEqual(120);
  });
}

test('just above the phone width Feedback is on the file line, and one row, every tile at its floor', async ({ page }) => {
  await page.setViewportSize({ width: 481, height: 874 });
  const source = await makePdfBuffer(null, { title: false, lines: [{ text: 'A line of text', y: 700 }] });
  await openTool(page, '/highlight-pdf/', { file: { name: 'row.pdf', buffer: source }, overlaySelector: '[data-page-overlay]' });

  const bar = page.locator('[data-editor-toolbar]');
  await expect(page.locator('[data-shell-aside] [data-feedback-button]')).toBeVisible();
  await page.setViewportSize({ width: 480, height: 874 });
  await expect(page.locator('[data-shell-aside] [data-feedback-button]')).toBeHidden();
  await page.setViewportSize({ width: 481, height: 874 });
  const tops = await bar.evaluate((el) => [...el.children]
    .filter((b) => b.getClientRects().length)
    .map((b) => Math.round(b.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  await expectControlsSized(bar, { selector: ':scope > *', minWidth: 44, minHeight: 44 });
});
