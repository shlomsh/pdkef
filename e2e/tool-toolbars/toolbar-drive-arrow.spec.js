import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../support/pdf.js';
import { waitForIsland } from '../support/tool.js';
import { addDriveArrow } from '../support/driveArrow.js';
import { expectFrame, token } from '../support/frame.js';

/* With Drive connected, a small arrow joins Download. It shows with a mouse or trackpad only (useSaveToDrive), so these widths
   are a narrow window on a computer. Under 920px it once fell to a third line of its own in Redact, and in Sign it was counted
   as a control, which parted Undo from Redo, and was drawn as a box beside Download's. Real layout only: jsdom has none. */

const WIDTHS = [360, 375, 390, 440, 480, 481, 600, 768, 919];

/** The lines with the arrow are the lines without it: how many controls are on each, the arrow with the last of them. */
const TOOLS = [
  { name: 'Sign', path: '/sign/?next=0', share: true, lines: (width) => (width < 700 ? [6, 6] : [12]) },
  { name: 'Sign', path: '/sign/?next=0', share: false, lines: (width) => (width < 645 ? [6, 5] : [11]) },
  // Seven 44px controls and the arrow are 336px, and the row has 313px at 360px: there they give up width, never height.
  { name: 'Redact', path: '/redact/', share: true, lines: () => [6, 7], narrowest: (width) => (width < 390 ? 40 : 44) },
  { name: 'Redact', path: '/redact/', share: false, lines: () => [6, 6] },
  { name: 'Redact in Hebrew', path: '/he/redact/', share: true, lines: () => [6, 7], narrowest: (width) => (width < 390 ? 40 : 44), rtl: true },
];

async function openWithArrow(page, { path, share }) {
  await page.addInitScript((can) => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: can ? () => true : undefined });
    Object.defineProperty(navigator, 'share', { configurable: true, value: can ? async () => {} : undefined });
  }, share);
  await page.goto(path);
  await waitForIsland(page);
  const buffer = await makePdfBuffer(null, { title: false, lines: [{ text: 'Drive arrow fixture' }] });
  await page.locator('#app input[type=file]').first().setInputFiles({ name: 'arrow.pdf', mimeType: 'application/pdf', buffer });
  await expect(page.locator('[data-editor-toolbar]')).toBeVisible();
  await addDriveArrow(page);
}

const measure = (page) => page.locator('[data-editor-toolbar]').evaluate((bar) => {
  const arrow = bar.querySelector('[data-drive-arrow]');
  const box = (el) => el.getBoundingClientRect();
  const controls = [...bar.children].filter((el) => el !== arrow && el.getClientRects().length);
  const byTop = Map.groupBy(controls, (el) => Math.round(box(el).top));
  const [d, a, b] = [box(arrow.previousElementSibling), box(arrow), box(bar)];
  const words = [...bar.querySelectorAll('button')].filter((el) => el.textContent.trim() && el.getClientRects().length).map((el) => {
    const label = [...el.querySelectorAll('span')].find((s) => /_label_/.test(s.className));
    const range = document.createRange();
    range.selectNodeContents(label);
    return { word: label.textContent, over: range.getBoundingClientRect().width - box(el).width, size: parseFloat(getComputedStyle(label).fontSize), shown: box(label).width > 2 };
  }).filter((w) => w.shown);
  return {
    lines: [...byTop].sort(([x], [y]) => x - y).map(([, line]) => line.length),
    gap: Math.max(a.left, d.left) - Math.min(a.right, d.right),
    step: Math.max(Math.abs(a.top - d.top), Math.abs(a.bottom - d.bottom)),
    spill: Math.max(...[...controls, arrow].map((el) => Math.max(b.left - box(el).left, box(el).right - b.right))),
    narrowest: Math.min(...controls.map((el) => box(el).width)),
    shortest: Math.min(a.height, ...controls.map((el) => box(el).height)),
    arrow: a.width,
    download: d.width,
    cut: words.filter((w) => w.over > 1).map((w) => `${w.word} by ${w.over.toFixed(1)}px`),
    smallest: Math.min(Infinity, ...words.map((w) => w.size)),
  };
});

for (const tool of TOOLS) {
  const { narrowest = () => 44 } = tool;
  test(`${tool.name} ${tool.share ? 'with' : 'without'} Share: the Drive arrow stays beside Download, in one outline`, async ({ page }) => {
    await page.setViewportSize({ width: WIDTHS[0], height: 844 });
    await openWithArrow(page, tool);
    const strong = await token(page, '--color-border-strong');
    const download = page.locator('[data-export-download="toolbar"]');
    const arrow = page.locator('[data-editor-toolbar] > [data-drive-arrow]');
    await download.evaluate((el) => { el.disabled = false; }); // Redact's waits for a first mark
    const [start, end] = tool.rtl ? ['right', 'left'] : ['left', 'right'];

    for (const width of WIDTHS) {
      await test.step(`at ${width}px`, async () => {
        await page.setViewportSize({ width, height: 844 });
        const row = await measure(page);
        const at = `at ${width}px: ${JSON.stringify(row)}`;
        expect.soft(row.lines, `lines ${at}`).toEqual(tool.lines(width));
        expect.soft(Math.abs(row.gap), `the arrow touches Download ${at}`).toBeLessThanOrEqual(0.5);
        expect.soft(row.step, `one height ${at}`).toBeLessThanOrEqual(0.5);
        expect.soft(row.spill, `inside the toolbar ${at}`).toBeLessThanOrEqual(0);
        expect.soft(row.narrowest, `narrowest control ${at}`).toBeGreaterThanOrEqual(narrowest(width));
        expect.soft(row.shortest, `shortest control ${at}`).toBeGreaterThanOrEqual(44);
        expect.soft(row.download, `Download never gives up width ${at}`).toBeGreaterThanOrEqual(44);
        expect.soft(row.arrow, `the arrow's width ${at}`).toBeGreaterThanOrEqual(28);
        expect.soft(row.cut, `words wider than their button ${at}`).toEqual([]);
        expect.soft(row.smallest, `smallest word ${at}`).toBeGreaterThan(7);
      });
    }

    for (const width of [360, 390, 440, 768]) {
      await page.setViewportSize({ width, height: 844 });
      await expectFrame(download, strong, ['top', 'bottom', start], `Download at ${width}px`);
      await expectFrame(arrow, strong, ['top', 'bottom', end], `arrow at ${width}px`);
      const before = await measure(page);
      await download.hover();
      await expectFrame(download, strong, ['top', 'bottom', start], `Download under the mouse at ${width}px`);
      expect(await measure(page), `nothing moves under the mouse at ${width}px`).toEqual(before);
      await page.mouse.move(0, 0);
    }
  });
}
