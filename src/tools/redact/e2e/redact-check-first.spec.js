import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// PDK-179: the saved copy is checked before it leaves the page. What jsdom cannot show: that the browser
// starts no download while the check holds the copy, that the hold hangs on screen under the sticky toolbar
// card at a desktop and a phone width, and that Fix it ends in a real download with the Saved strip.

const twoPagesNamingDana = () => makePdfBuffer(null, { title: false, pages: 2, lines: (i) => [{ text: 'Dana Levi' }, { text: `Page ${i + 1} of the letter`, y: 600 }] });

async function expectInViewport(page, locator, what) {
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${what} has no box`).not.toBeNull();
  expect(box.y, `${what} starts above the viewport`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what} ends below the viewport`).toBeLessThanOrEqual(viewport.height);
}

for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`a repeat left on another page holds the download until Fix it, at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.addInitScript(() => localStorage.clear());
    await page.goto('/redact');
    await waitForIsland(page);
    const chooser = page.waitForEvent('filechooser');
    await page.getByText('Choose file', { exact: true }).click();
    await (await chooser).setFiles({ name: 'letter.pdf', mimeType: 'application/pdf', buffer: await twoPagesNamingDana() });
    const toolbar = page.getByRole('toolbar', { name: 'PDF redaction' });

    // A Blackout over "Dana Levi" on page 1 only; page 2 still names her.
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

    const downloads = [];
    page.on('download', (download) => downloads.push(download.suggestedFilename()));
    await toolbar.getByRole('button', { name: 'Download', exact: true }).click();

    const hold = page.locator('[data-redact-hold="download"]').first();
    await expect(hold).toBeVisible();
    await expect(hold).toContainText('“Dana Levi” · Page 2');
    expect(downloads, 'nothing downloads while the copy is held').toEqual([]);
    await expectInViewport(page, hold.locator('[data-redact-hold-fix]'), 'Fix it');
    await expectInViewport(page, hold.locator('[data-redact-hold-anyway]'), 'Download anyway');
    await page.screenshot({ path: test.info().outputPath(`check-first-hold-${size.width}.png`) });

    const fixed = page.waitForEvent('download');
    await hold.locator('[data-redact-hold-fix]').click();
    expect((await fixed).suggestedFilename()).toBe('redacted_letter.pdf');
    await expect(page.locator('[class*="redact-box"]')).toHaveCount(2);
    await expect(page.locator('[data-redact-done-strip] [data-redact-done-result]')).toContainText('Saved');
    await expect(hold).toHaveCount(0);
    expect(downloads).toEqual(['redacted_letter.pdf']);
  });
}
