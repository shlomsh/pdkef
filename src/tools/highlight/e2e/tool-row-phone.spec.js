import { test, expect } from '@playwright/test';
import { openTool, waitForIsland } from '../../../../e2e/support/tool.js';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { expectControlsSized } from '../../../../e2e/support/layout.js';

/* READ-04: Highlight's phone row is six controls on one line, Full screen among them, and the arrow joined to Download whose
   menu holds Share and the ways to print. Each label stays readable and inside its button, and the file line above holds the
   name and the whole swipe hint. */

test.use({ serviceWorkers: 'block', hasTouch: true, isMobile: true });

for (const size of [{ width: 402, height: 874 }, { width: 375, height: 812 }]) {
  test(`phone tool row at ${size.width}px: readable labels inside their buttons, one row`, async ({ page }) => {
    await page.setViewportSize(size);
    const source = await makePdfBuffer(null, { title: false, lines: [{ text: 'A line of text', y: 700 }] });
    await openTool(page, '/highlight-pdf/', { file: { name: 'row.pdf', buffer: source }, overlaySelector: '[data-page-overlay]' });

    const rows = await page.evaluate(() => {
      const bar = document.querySelector('[data-editor-toolbar]');
      return [...bar.children]
        .filter((b) => b.getClientRects().length && !b.matches('[data-drive-arrow]'))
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

/* The arrow once fell to a line of its own, away from Download. */
test('the arrow stays beside Download in one row, and its menu stands inside the screen', async ({ page }) => {
  await page.addInitScript(() => { navigator.canShare = () => true; navigator.share = async () => {}; });
  await page.setViewportSize({ width: 320, height: 780 });
  const source = await makePdfBuffer(null, { title: false, lines: [{ text: 'A line of text', y: 700 }] });
  await openTool(page, '/highlight-pdf/', { file: { name: 'row.pdf', buffer: source }, overlaySelector: '[data-page-overlay]' });

  for (const width of [320, 360, 390, 440, 481, 768, 919]) {
    await page.setViewportSize({ width, height: 780 });
    await page.locator('[data-drive-arrow]').click();
    const look = await page.evaluate(() => {
      const bar = document.querySelector('[data-editor-toolbar]');
      const boxes = [...bar.children].filter((el) => el.getClientRects().length).map((el) => el.getBoundingClientRect());
      const [download, arrow] = boxes.slice(-2);
      const menu = document.querySelector('[role="menu"]').getBoundingClientRect();
      const heading = document.createRange();
      heading.selectNodeContents(document.querySelector('[role="menu"] [role="group"] > div'));
      const menuHeading = heading.getBoundingClientRect();
      const lefts = (selector) => [...document.querySelectorAll(`[role="menu"] [role="menuitem"] ${selector}`)].map((el) => Math.round(el.getBoundingClientRect().left));
      return {
        tops: new Set(boxes.map((r) => r.top)).size,
        heights: new Set(boxes.map((r) => r.height)).size,
        seam: Math.abs(arrow.left - download.right),
        inside: arrow.right <= bar.getBoundingClientRect().right && menu.left >= 5 && menu.right <= innerWidth - 5,
        shortest: Math.min(...boxes.map((r) => r.height)),
        narrowest: Math.min(...boxes.map((r) => r.width)),
        columns: [new Set(lefts('> svg')).size, new Set(lefts('> span')).size],
        heading: lefts('> svg')[0] - Math.round(menuHeading.left),
      };
    });
    expect(look, `at ${width}px`).toMatchObject({ tops: 1, heights: 1, inside: true, columns: [1, 1] });
    expect(Math.abs(look.heading), `heading on the icons' edge at ${width}px`).toBeLessThanOrEqual(1);
    expect(look.seam, `seam at ${width}px`).toBeLessThanOrEqual(0.5);
    expect(look.shortest, `shortest at ${width}px`).toBeGreaterThanOrEqual(44);
    expect(look.narrowest, `narrowest at ${width}px`).toBeGreaterThanOrEqual(width < 360 ? 36 : 44);
    await page.keyboard.press('Escape');
  }
});

/* "Download" once stood 1 px from its own outline, and that outline 1 px inside the edge its neighbours fill. */
// The smallest phones give up 3 px of the edge to keep "Full screen" on one line.
for (const [width, offset] of [[360, 3], [375, 0.5], [390, 0.5], [440, 0.5]]) {
  test(`at ${width}px each word stands clear of its tile's edge, and the name starts where the row does`, async ({ page }) => {
    await page.addInitScript(() => { navigator.canShare = () => true; navigator.share = async () => {}; });
    await page.setViewportSize({ width, height: 812 });
    const source = await makePdfBuffer(null, { title: false, lines: [{ text: 'A line of text', y: 700 }] });
    await openTool(page, '/highlight-pdf/', { file: { name: 'row.pdf', buffer: source }, overlaySelector: '[data-page-overlay]' });
    const look = await page.evaluate(() => {
      const bar = document.querySelector('[data-editor-toolbar]');
      const buttons = [...bar.querySelectorAll(':scope > button:not([data-drive-arrow]), :scope > * > button')].filter((b) => b.getClientRects().length);
      const words = (b) => { const range = document.createRange(); range.selectNodeContents([...b.querySelectorAll('span')].at(-1)); return range.getBoundingClientRect(); };
      const name = document.querySelector('[data-file-identity]').firstElementChild.getBoundingClientRect();
      return {
        room: Math.min(...buttons.map((b) => (b.getBoundingClientRect().width - words(b).width) / 2)),
        heights: new Set(buttons.map((b) => b.getBoundingClientRect().height)).size,
        tops: new Set(buttons.map((b) => b.getBoundingClientRect().top)).size,
        outline: getComputedStyle(buttons.at(-1)).borderTopColor,
        start: Math.abs(name.left - buttons[0].getBoundingClientRect().left),
      };
    });
    expect(look.room).toBeGreaterThanOrEqual(2);
    expect([look.heights, look.tops]).toEqual([1, 1]);
    expect(look.outline).not.toBe('rgba(0, 0, 0, 0)');
    expect(look.start).toBeLessThanOrEqual(offset);
  });
}

/* A cut name leaves a few spare pixels; on a right-to-left page a Latin name once left them between itself and the row's edge. */
test('on a Hebrew page a cut Latin name still starts at the edge of the row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/he/highlight-pdf/');
  await waitForIsland(page);
  const buffer = await makePdfBuffer(null, { title: false, lines: [{ text: 'A line of text', y: 700 }] });
  await page.locator('input[type=file]').first().setInputFiles({ name: 'scanned-book.pdf', mimeType: 'application/pdf', buffer });
  await page.locator('[data-page-overlay]').first().waitFor();
  const ends = () => page.evaluate(() => {
    const line = document.querySelector('[data-output-name] bdi');
    return { cut: line.textContent.includes('…') || line.textContent.includes('...'), text: line.lastElementChild.getBoundingClientRect().right, row: document.querySelector('[data-marker-button]').getBoundingClientRect().right };
  });
  await expect.poll(async () => (await ends()).cut).toBe(true);
  const { text, row } = await ends();
  expect(Math.abs(text - row)).toBeLessThanOrEqual(0.5);
});
