import { test, expect } from '@playwright/test';
import { openTool } from '../../../../e2e/support/tool.js';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { expectControlsSized } from '../../../../e2e/support/layout.js';

/* READ-04: Highlight's six controls sit in one row (Full screen is the chip in the file line, not a tile), but Sign's phone rule
   sizes the label font from --controls-per-row, which defaulted to 4 here: labels wrapped badly and "Download"
   clipped on a 402px phone. The row declares its own count so the label stays readable and inside its button.
   Feedback is the round button before that chip (PDK-299) and stands down at 480px and below, where the hint needs the room. */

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
      expect(r.lines, `${r.text} line count`).toBeLessThanOrEqual(1);
    }
    expect(new Set(rows.map((r) => r.top)).size).toBe(1);
    const bar = page.locator('[data-editor-toolbar]');
    await expectControlsSized(bar, { selector: ':scope > *', minWidth: 44, minHeight: 44 });
    await expectControlsSized(bar, { selector: 'svg', minWidth: 8, minHeight: 8 });

    // READ-29: the Full screen chip shares the file line with the name and the pen hint. It makes the card no taller,
    // the name keeps its floor, and the finger still gets 44 px.
    const line = await page.evaluate(() => {
      const row = document.querySelector('[data-file-identity]');
      const aside = row.querySelector('[data-shell-aside]');
      const chip = aside.querySelector('[data-fullscreen-toggle]');
      const withChip = row.getBoundingClientRect().height;
      aside.style.display = 'none';
      const without = row.getBoundingClientRect().height;
      aside.style.display = '';
      return {
        withChip, without,
        name: row.firstElementChild.getBoundingClientRect().width,
        // The floor is min(8.5rem, 40%) of the row's content box (its padding is not part of the 40%).
        floor: Math.min(8.5 * parseFloat(getComputedStyle(document.documentElement).fontSize),
          0.4 * (row.clientWidth - parseFloat(getComputedStyle(row).paddingLeft) - parseFloat(getComputedStyle(row).paddingRight))),
        // The chip's 44 px area is really there to the finger: a press up to 21 px above its middle lands on it, and below
        // it every press lands on it or on the tool row's own tile (at 375 px the two 44 px areas share about 3 px, and
        // the tile keeps them). Never on nothing.
        hit: (() => { const r = chip.getBoundingClientRect(); const x = r.left + r.width / 2; const y = r.top + r.height / 2;
          const at = (d) => document.elementFromPoint(x, y + d);
          const up = [-21, -14, -7, 0].every((d) => at(d)?.closest('[data-fullscreen-toggle]') === chip);
          const down = [7, 14, 21].every((d) => at(d)?.closest('[data-fullscreen-toggle]') === chip || !!at(d)?.closest('[data-editor-toolbar] > *'));
          return up && down; })(),
        chipRight: chip.getBoundingClientRect().right,
        rowRight: row.getBoundingClientRect().right,
      };
    });
    expect(line.withChip, 'the chip adds no height to the file line').toBeLessThanOrEqual(line.without + 1);
    expect(line.name, 'the file name keeps its floor').toBeGreaterThanOrEqual(line.floor - 1);
    expect(line.hit, 'the chip answers a press across 44 px, sharing only with the tile below').toBe(true);
    expect(line.chipRight).toBeLessThanOrEqual(line.rowRight + 0.5);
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
