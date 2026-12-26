import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// EditorExportActions.tsx (shared by Sign and Redact) drops the sticky toolbar's
// Download below 920px once Share exists (`.desktop-download`), unless the tool
// passes keepDownloadOnPhone. Redact does, so its phone toolbar carries both;
// Sign's toolbar is too full and still drops it. The completion row below the
// document never hides either control. The wrap is real CSS (SignToolbar.module.css,
// reused by Redact), so jsdom - which never loads module CSS or runs a layout engine - cannot prove it
// (see CLAUDE.md's "some editor bugs require a browser, not jsdom"). This is the
// one guard that does.

const makePdfBuffer = () => buildPdf(null, { title: false, lines: [{ text: 'Redact mobile export fixture' }] });

async function openRedactTool(page) {
  // Native Share is not exposed in every browser context. Supply its
  // supported shape before the island loads, matching merge-layout.spec.js -
  // this is the one condition the toolbar's Download-hiding rule is gated on.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', { configurable: true, value: async () => {} });
  });

  await page.goto('/redact');
  await waitForIsland(page);
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.locator('#app').getByText('Choose file', { exact: true }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: 'redact-mobile-export.pdf',
    mimeType: 'application/pdf',
    buffer: await makePdfBuffer(),
  });
  await expect(page.locator('[class*="page-wrapper"]')).toBeVisible();
}

async function drawBox(page) {
  await page.getByRole('button', { name: 'Blackout', exact: true }).click();
  const overlay = page.locator('.redact-draw-area').first();
  await overlay.scrollIntoViewIfNeeded();
  const area = await overlay.boundingBox();
  if (!area) throw new Error('PDF redaction overlay has no bounding box');
  await page.mouse.move(area.x + area.width * 0.3, area.y + area.height * 0.3);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * 0.6, area.y + area.height * 0.36, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[class*="redact-box"]')).toHaveCount(1);
}

/** Two equal halves that fill the row, Share the quieter one. It once huddled at the start, both painted alike. */
async function expectEvenFinishPair(page) {
  const pair = page.locator('[class*="action-row"] [class*="export-actions"]').first();
  await expect(pair.getByRole('button', { name: 'Download', exact: true })).toBeVisible();
  await expect(pair.getByRole('button', { name: 'Share', exact: true })).toBeVisible();

  const look = await pair.evaluate((el) => {
    const [download, share] = [...el.querySelectorAll('button')];
    const widthOf = (b) => b.getBoundingClientRect().width;
    return {
      widths: [Math.round(widthOf(download)), Math.round(widthOf(share))],
      rowWidth: Math.round(el.parentElement.getBoundingClientRect().width),
      spanned: Math.round(widthOf(download) + widthOf(share)),
      downloadFill: getComputedStyle(download).backgroundColor,
      shareFill: getComputedStyle(share).backgroundColor,
    };
  });
  expect(Math.abs(look.widths[0] - look.widths[1]), `Download is ${look.widths[0]}px and Share is ${look.widths[1]}px`).toBeLessThanOrEqual(1);
  const unfilled = look.rowWidth - look.spanned;
  expect(unfilled, `the pair spans ${look.spanned}px of a ${look.rowWidth}px row`).toBeLessThanOrEqual(24);
  expect(unfilled, `the pair spans ${look.spanned}px, past its ${look.rowWidth}px row`).toBeGreaterThanOrEqual(0);
  expect(look.shareFill, `Share and Download are both painted ${look.shareFill}`).not.toBe(look.downloadFill);
}

test('Download and Share stay together: in the phone toolbar, and as an even pair under the document', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openRedactTool(page);

  await test.step('the phone toolbar keeps both', async () => {
    const toolbar = page.getByRole('toolbar', { name: 'PDF redaction' });
    await expect(toolbar.getByRole('button', { name: 'Share', exact: true })).toBeVisible();
    await expect(toolbar.getByRole('button', { name: 'Download', exact: true })).toBeVisible();
  });

  // The row under the document exists once there is something to download.
  await drawBox(page);
  await test.step('an even pair on a phone', () => expectEvenFinishPair(page));
  await test.step('the same pair on a desktop', async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await expectEvenFinishPair(page);
    await page.setViewportSize({ width: 390, height: 844 });
  });

  // Share once ran off the right edge here (reported 2026-10-20). Asked as "is a button outside the row that
  // holds it", never as a width: the system font draws these labels differently on every platform.
  await test.step('both inside the card in full screen on a phone', async () => {
    await page.getByRole('button', { name: /Full screen/i }).click();
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
    const row = page.locator('[class*="action-row"]').first();
    await expect(row).toBeVisible();
    const spill = await row.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return [...el.querySelectorAll('button')].map((button) => ({
        name: (button.textContent || '').trim(),
        past: Math.round(button.getBoundingClientRect().right - box.right),
        before: Math.round(box.left - button.getBoundingClientRect().left),
      }));
    });
    expect(spill.length).toBeGreaterThanOrEqual(2);
    for (const button of spill) {
      expect(button.past, `"${button.name}" runs ${button.past}px past the end of the row that holds it`).toBeLessThanOrEqual(1);
      expect(button.before, `"${button.name}" starts ${button.before}px before the row that holds it`).toBeLessThanOrEqual(1);
    }
  });
});
