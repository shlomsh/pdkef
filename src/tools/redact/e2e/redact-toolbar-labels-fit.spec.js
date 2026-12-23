import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { addDriveArrow } from '../../../../e2e/support/driveArrow.js';

// RED-61: after a Delete export the Redact toolbar has eleven controls, and
// at 390px six per row gave each one 44.9px, narrower than "Download" (52.2px
// of text). Labels are in the system font stack, so no pixel count holds on
// every machine; the property that does is that every label's text extent
// sits inside its own button's border box, on both sides. A Range measures
// both sides (scrollWidth only reports the inline-end half of a centred
// label's overflow). Every offender is collected and named, never the first.

const makeFixture = () => makePdfBuffer(null, { size: [300, 400], title: false, lines: [{ text: 'KEEP ME', x: 40, y: 320, size: 20, gray: null }, { text: 'SECRET 123', x: 40, y: 80, size: 20, gray: null }] });

const WIDTHS = [360, 375, 390, 414, 430, 600, 700, 744, 768, 820, 834];

async function openFixture(page, width) {
  await page.setViewportSize({ width, height: 844 });
  await page.goto('/redact');
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Choose file', { exact: true }).click();
  await (await chooser).setFiles({ name: 'toolbar-fit.pdf', mimeType: 'application/pdf', buffer: await makeFixture() });
  await expect(page.locator('[class*="page-wrapper"]').first()).toBeVisible();
}

/** Phones held sideways: the first two are too narrow for one line of controls, the others are not. */
const SIDEWAYS = [[568, 320], [640, 360], [667, 375], [844, 390]];

/** Collects every label that leaves its own button, or is too small to read, at each size. */
async function expectLabelsInside(page, toolbar, where) {
  for (const [width, height] of [...WIDTHS.map((w) => [w, 844]), ...SIDEWAYS]) {
    await test.step(`${where} at ${width}x${height}`, async () => {
      await page.setViewportSize({ width, height });
      const rows = await toolbar.evaluate((bar) => {
        const out = [];
        for (const button of bar.querySelectorAll('button')) {
          const box = button.getBoundingClientRect();
          if (box.width === 0) continue;
          const range = document.createRange();
          range.selectNodeContents(button);
          const text = range.getBoundingClientRect();
          out.push({
            label: button.textContent.trim() || button.getAttribute('aria-label') || '(icon)',
            overhang: Math.max(box.left - text.left, text.right - box.right, box.top - text.top, text.bottom - box.bottom),
            hasText: button.textContent.trim().length > 0,
            size: parseFloat(getComputedStyle(button.lastElementChild).fontSize),
          });
        }
        return out;
      });
      expect(rows.length, 'the toolbar rendered its buttons').toBeGreaterThanOrEqual(10);
      const names = rows.filter((row) => row.hasText && row.overhang > 0).map((row) => `${row.label} (overhang ${row.overhang.toFixed(1)}px)`);
      expect.soft(names, `labels that leave their button on ${where} at ${width}x${height}`).toEqual([]);
      expect.soft(Math.min(...rows.filter((row) => row.hasText).map((row) => row.size)), `the smallest label on ${where} at ${width}x${height}`).toBeGreaterThan(7);
    });
  }
}

test('every Redact toolbar label sits inside its button on phones and tablets', async ({ page }) => {
  // As on an iPhone: Share is in the row, and with no full screen for a page the tool fills the window itself.
  await page.addInitScript(() => {
    navigator.canShare = () => true;
    navigator.share = async () => {};
    Element.prototype.requestFullscreen = undefined;
    // Asked for a rating a moment ago: otherwise its dialog opens a few seconds after the download and covers the toolbar.
    localStorage.setItem('pdkef:rating-asked-at', String(Date.now()));
  });
  await openFixture(page, WIDTHS[0]);

  const toolbar = page.getByRole('toolbar', { name: 'PDF redaction' });
  await toolbar.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('[class*="delete-candidate"][title*="SECRET 123"]').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    toolbar.getByRole('button', { name: 'Download', exact: true }).click(),
  ]);
  await download.path();

  await expectLabelsInside(page, toolbar, 'the page');

  // Full screen swaps in a longer word, "Exit full screen", which spilled out of its button on every phone (PDK-216).
  await toolbar.getByRole('button', { name: 'Full screen', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: 'Exit full screen', exact: true })).toBeVisible();
  await expectLabelsInside(page, toolbar, 'full screen');
});

/** How many controls sit on each line, top to bottom; the Drive arrow is part of Download, so it is named, not counted. */
const lines = (page) => page.locator('[data-editor-toolbar]').evaluate((bar) => {
  const byLine = new Map();
  for (const control of bar.children) {
    const box = control.getBoundingClientRect();
    if (box.width === 0) continue;
    const middle = Math.round((box.top + box.height / 2) / 10); // controls differ by 4px in height and are centred in their line
    byLine.set(middle, [...(byLine.get(middle) ?? []), control]);
  }
  return [...byLine].sort(([a], [b]) => a - b)
    .map(([, controls]) => `${controls.filter((c) => !c.matches('[data-drive-arrow]')).length}${controls.some((c) => c.matches('[data-drive-arrow]')) ? ' and the arrow' : ''}`);
});

// PDK-209: from 481 to 919px the row is two even lines, whatever is in it. The Drive arrow once dropped onto a third line
// by itself, and a picture's ten controls split 6 and 4.
test('on a tablet the toolbar is two even lines, with the Drive arrow beside Download, and for a picture', async ({ page }) => {
  await page.addInitScript(() => { navigator.canShare = () => true; navigator.share = async () => {}; });
  await openFixture(page, 768);
  const at = async (expected) => {
    for (const width of [481, 640, 768, 919]) {
      await page.setViewportSize({ width, height: 844 });
      expect.soft(await lines(page), `at ${width}px`).toEqual(expected);
    }
  };
  await at(['6', '6']);
  // A phone held sideways is as wide as a tablet but has no height for a second line.
  await page.setViewportSize({ width: 844, height: 390 });
  expect.soft(await lines(page), 'a phone held sideways').toEqual(['12']);

  await addDriveArrow(page);
  await at(['6', '6 and the arrow']);

  // A picture has no text, so no Delete and no Find: ten controls.
  await page.locator('[data-editor-toolbar]').evaluate((bar) => {
    bar.querySelector('[data-drive-arrow]').remove();
    for (const name of ['Delete', 'Find']) [...bar.children].find((c) => c.textContent.trim() === name).remove();
  });
  await at(['5', '5']);
});
