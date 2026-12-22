import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/* MERGE-11 / Direction A hand-off row (2026-09-13): PdfShareButton only
   renders once `navigator.share`/`canShare` exist, so a real device without
   the Web Share API never gets a dead Share button - it is simply absent,
   and the hand-off row is Compress / Sign only. This guard supplies
   the API (the same `addInitScript` pattern merge-layout.spec.js uses) so
   the row's shape - Share first, then Compress, then Sign, all on one
   line even at phone width - can be asserted at all.

   Run against the production build with `npx playwright test
   src/tools/merge/e2e/merge-share.spec.js` once a build exists; a scratch script
   verified this same guard against the 4399 dev server (see the epic's
   report for the measured numbers) since the preview on 4173 serves
   whatever was last built, which does not yet include this change. */

// The narrowest phone width regardless of which project's own default
// viewport runs this (chromium's project default is a 1600px desktop size) -
// the one-line, labels-fit requirement is specifically about the phone row.
test.use({ viewport: { width: 320, height: 720 } });

async function loadReadyRowWithShare(page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => {} });
  });

  await page.goto('/merge/');
  await waitForIsland(page);

  const files = await Promise.all(['first.pdf', 'second.pdf'].map(async (name) => ({
    name,
    mimeType: 'application/pdf',
    buffer: await makePdfBuffer(name),
  })));
  await page.locator('input[type="file"]').setInputFiles(files);

  await expect(page.locator('[data-state="ready"]')).toBeVisible({ timeout: 10_000 });

  const handoffButtons = page.locator('[class*="handoff-row"] > button, [class*="handoff-row"] > a');
  await expect(handoffButtons).toHaveCount(3);
  return handoffButtons;
}

// Measures the icon and label's own extent against the button's border box
// on both sides. scrollWidth cannot do this: a centred label that overflows
// spills out of both edges, and scrollWidth only reports the inline-end one.
// The labels are in the system font stack, so no fixed number of pixels
// holds on every machine (a 6px and then a 4px floor both failed on CI's
// Linux fonts, runs 36051842433 and 36053109356). Two checks that do:
// every label stays inside its border, and, where the row has room, the
// spare width is shared evenly, so every button has the same clearance.
// Equal-width buttons fail the second with any font (3px for Compress
// against 22px for Sign on macOS).
async function readClearances(handoffButtons) {
  return handoffButtons.evaluateAll((nodes) => nodes.map((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    const content = range.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    return { label: node.textContent.trim(), clearance: Math.min(content.left - box.left, box.right - content.right) };
  }));
}

async function expectEveryLabelInsideItsBorder(handoffButtons) {
  for (const { label, clearance } of await readClearances(handoffButtons)) {
    expect(clearance, label).toBeGreaterThan(0);
  }
}

async function expectSpareWidthSharedEvenly(handoffButtons) {
  const clearances = await readClearances(handoffButtons);
  const values = clearances.map(({ clearance }) => clearance);
  expect(Math.max(...values) - Math.min(...values), JSON.stringify(clearances)).toBeLessThanOrEqual(1);
}

// The desktop rail is a fixed 320px, so with Share present each button is
// about 93px wide. "Compress it" once overflowed its own border there and a
// desktop-only font shrink papered over it; the labels are short enough now
// to fit at the row's normal size, and this keeps them that way.
test('the hand-off row leads with Share on one line at 320px, and every label fits on the desktop rail', async ({ page }) => {
  const handoffButtons = await loadReadyRowWithShare(page);

  const first = handoffButtons.nth(0);
  await expect(first).toBeVisible();
  await expect(first).toContainText('Share');

  const boxes = await handoffButtons.evaluateAll((nodes) => nodes.map((node) => {
    const rect = node.getBoundingClientRect();
    return { y: rect.y, height: rect.height };
  }));
  expect(boxes).toHaveLength(3);
  const firstY = boxes[0].y;
  for (const box of boxes) {
    expect(Math.abs(box.y - firstY)).toBeLessThanOrEqual(2);
  }

  // Every hand-off button carries an icon before its label (Share keeps its
  // own glyph; Compress and Sign use their launcher icons).
  const svgCounts = await handoffButtons.evaluateAll((nodes) => nodes.map((node) => node.querySelectorAll('svg').length));
  for (const count of svgCounts) {
    expect(count).toBeGreaterThanOrEqual(1);
  }

  // At the row's own size, with no font shrink, even at 320px.
  await expectEveryLabelInsideItsBorder(handoffButtons);

  await test.step('on the desktop rail, the spare width is shared evenly', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('ul[class*="file-list"]')).toBeVisible();
    await expect(handoffButtons).toHaveCount(3);
    await expectEveryLabelInsideItsBorder(handoffButtons);
    await expectSpareWidthSharedEvenly(handoffButtons);
  });
});
