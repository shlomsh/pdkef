import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';
import { clearStorageKeepingRatingQuiet } from '../../../../e2e/support/rating.js';

// PDK-179, PDK-186: the saved copy is checked before it leaves the page, and words left somewhere are a note beside the
// saved file. What jsdom cannot show: that the browser really downloads with words left, that the note is on screen with
// the Saved message, with a mouse and on touch, whatever tool is armed, and that a real page render tells a word in plain
// sight from a hidden one.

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
  await clearStorageKeepingRatingQuiet(page);
  await page.goto('/redact');
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#app').getByText('Choose file', { exact: true }).click();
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

/** The note beside a saved file, with the names of the copies saved so far. */
function watchSaves(page) {
  const names = [];
  page.on('download', (download) => names.push(download.suggestedFilename()));
  return { names, question: page.locator('[data-redact-save-ask]') };
}

test('Download on a long file never waits for an answer: the note comes with the Saved message, and Show me leads there', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const { names, question } = watchSaves(page);
  const toolbar = await coverFirstName(page, await pagesNamingDana({ pages: 51 }));
  const download = toolbar.getByRole('button', { name: 'Download', exact: true });
  // Its pages are read in idle moments, and then a long file has its count too.
  await expect(download.locator('[data-export-badge]')).toHaveText('1 left', { timeout: 20_000 });
  await download.click();
  await expect.poll(() => names).toEqual(['redacted_letter.pdf']);
  await expect(question).toContainText('Still in 1 other place');
  await expectInViewport(page, question, 'the note');
  const saved = page.locator('[data-redact-done-strip]');
  await expect(saved.locator('[data-redact-done-result]')).toContainText('Saved');
  await expect(saved.locator('[data-redact-save-ask]'), 'one card, not one over the other').toHaveCount(1);

  await question.getByRole('button', { name: 'Show me' }).click();
  await expect(page.locator('[data-redact-places]')).toContainText('2 of 2');
  await expect(question).toHaveCount(0);
});

test.describe('on touch, with Blur armed', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('Download saves, and says in the bar at the bottom of the screen what is left, also words nobody sees', async ({ page }) => {
    const { names, question } = watchSaves(page);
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

    await download.tap();
    await expect.poll(() => names).toEqual(['redacted_letter.pdf']);
    await expect(question).toContainText('Still in 1 other place');
    await expectInViewport(page, question, 'the note');
    const bar = await question.boundingBox();
    expect(bar.y + bar.height, 'at the bottom of the screen').toBeGreaterThan(844 - 24);
    for (const name of ['Show me', 'Close']) {
      expect((await question.getByRole('button', { name }).boundingBox()).height, name).toBeGreaterThanOrEqual(44);
    }

    await question.getByRole('button', { name: 'Close' }).tap();
    await expect(question).toHaveCount(0);
    await expect(badge, 'the place is still left').toHaveText('1 left');
  });
});
