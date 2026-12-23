import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// PDK-179, PDK-204: the saved copy is checked before it leaves the page. What jsdom cannot show: that the browser
// starts no download while the check holds the copy, that a hold or a repeat hangs on screen under the sticky toolbar
// card at a desktop and a phone width, whatever tool is armed on touch, and that a real page render tells a word in
// plain sight from a hidden one.

/** Dana Levi on the first two pages; `unseen` writes the second in white, which no reader sees. */
const pagesNamingDana = ({ pages = 2, unseen = false } = {}) => makePdfBuffer('Letter', { pages, lines: (i) => [
  ...(i < 2 ? [{ text: 'Dana Levi', gray: unseen && i === 1 ? 1 : 0.1 }] : []),
  { text: `Page ${i + 1} of the letter`, y: 600 },
] });

async function expectInViewport(page, locator, what) {
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${what} has no box`).not.toBeNull();
  expect(box.y, `${what} starts above the viewport`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what} ends below the viewport`).toBeLessThanOrEqual(viewport.height);
}

/** Opens the file and draws a Blackout over "Dana Levi" on page 1 only; page 2 still names her. */
async function coverFirstName(page, buffer) {
  await page.addInitScript(() => localStorage.clear());
  await page.goto('/redact');
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Choose file', { exact: true }).click();
  await (await chooser).setFiles({ name: 'letter.pdf', mimeType: 'application/pdf', buffer });
  const toolbar = page.getByRole('toolbar', { name: 'PDF redaction' });
  await toolbar.getByRole('button', { name: 'Blackout', exact: true }).click();
  const overlay = page.locator('.redact-draw-area').first();
  // At the top of the page, so the drag starts on page 1 and not under the sticky toolbar card.
  await expect(overlay).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  const area = await overlay.boundingBox();
  if (!area) throw new Error('PDF redaction overlay has no bounding box');
  await page.mouse.move(area.x + area.width * 0.08, area.y + area.height * 0.05);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * 0.4, area.y + area.height * 0.11, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[class*="redact-box"]')).toHaveCount(1);
  return toolbar;
}

test('a repeat in plain sight downloads, and the Saved message offers to cover it, on a desktop and a phone', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Longer than the files whose words are read while covering, so nothing told the person before (PDK-186).
  const toolbar = await coverFirstName(page, await pagesNamingDana({ pages: 51 }));
  const saved = page.waitForEvent('download');
  await toolbar.getByRole('button', { name: 'Download', exact: true }).click();
  expect((await saved).suggestedFilename()).toBe('redacted_letter.pdf');

  const strip = page.locator('[data-redact-done-strip]');
  await expect(strip.locator('[data-redact-repeats]')).toContainText('“Dana Levi” is also on page 2.');
  const cover = strip.getByRole('button', { name: 'Cover it too' });
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await test.step(`on screen at ${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      await expectInViewport(page, cover, 'Cover it too');
    });
  }

  const covered = page.waitForEvent('download');
  await cover.click();
  await covered;
  await expect(page.locator('[class*="redact-box"]')).toHaveCount(2);
  await expect(strip.locator('[data-redact-done-result]')).toContainText('Saved');
  await expect(strip.locator('[data-redact-repeats]')).toHaveCount(0);
});

test.describe('on touch, with Blur armed', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a word nobody sees holds the download, on screen, until Fix it', async ({ page }) => {
    const toolbar = await coverFirstName(page, await pagesNamingDana({ unseen: true }));
    // PDK-186: Download says a place is left, on screen, clear of its own label, and is no bigger for it.
    const download = toolbar.getByRole('button', { name: 'Download', exact: true });
    const badge = download.locator('[data-export-badge]');
    await expect(badge).toHaveText('1 left');
    await expectInViewport(page, badge, 'the count on Download');
    const [pill, label, button] = await Promise.all([badge, download.locator('span').last(), download].map((part) => part.boundingBox()));
    expect(pill.y + pill.height).toBeLessThanOrEqual(label.y);
    expect(button.height).toBe((await toolbar.getByRole('button', { name: 'Undo', exact: true }).boundingBox()).height);
    await toolbar.getByRole('button', { name: 'Blur', exact: true }).tap();
    await expect(page.locator('[data-brush-controls]')).toBeVisible();

    const downloads = [];
    page.on('download', (download) => downloads.push(download.suggestedFilename()));
    await toolbar.getByRole('button', { name: 'Download', exact: true }).tap();
    const hold = page.locator('[data-redact-hold-strip] [data-redact-hold="download"]');
    await expect(hold).toBeVisible();
    await expectInViewport(page, hold.locator('[data-redact-hold-fix]'), 'Fix it');
    await expectInViewport(page, hold.locator('[data-redact-hold-anyway]'), 'Download anyway');
    expect(downloads, 'nothing downloads while the copy is held').toEqual([]);

    await hold.locator('[data-redact-hold-fix]').tap();
    await expect.poll(() => downloads).toEqual(['redacted_letter.pdf']);
    await expect(page.locator('[data-redact-hold]')).toHaveCount(0);
  });
});
