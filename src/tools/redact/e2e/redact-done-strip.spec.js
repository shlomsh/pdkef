import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// RED-66: the toolbar Download finishes where the person is looking. The strip
// hangs under the sticky toolbar card, so whether the result, both hand-offs and
// the rating dialog (SEO-55) are on screen after a click is real layout (the card's sticky
// offset, the strip's absolute placement, the phone toolbar's height), which
// jsdom cannot measure. So is what the check found, its "Show me" stopping clear of that card,
// and the strip stepping aside while the check is on screen (PDK-185).

/** Above the text, so nothing is covered. Each word is on one page only, so nothing repeats either. */
const ABOVE_THE_TEXT = { from: [0.3, 0.1], to: [0.6, 0.14] };
/** Over the first half of "Confidential": the rest of the word stays on the page. */
const HALF_A_WORD = { from: [0.1, 0.27], to: [0.19, 0.305] };
const PAGES = ['Confidential', 'Second sheet', 'Third leaf'];

const makePdfBuffer = () => buildPdf(null, { title: false, pages: PAGES.length, lines: (i) => [{ text: PAGES[i], y: 560 }] });

async function openWithOneBox(page, { from, to }, { askedAlready = false } = {}) {
  // A fresh device: the rating ask's 14-day cadence allows it, unless it was asked a moment ago.
  await page.addInitScript((asked) => { localStorage.clear(); if (asked) localStorage.setItem('pdkef:rating-asked-at', String(Date.now())); }, askedAlready);
  await page.goto('/redact');
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Choose file', { exact: true }).click();
  await (await chooser).setFiles({ name: 'done-strip.pdf', mimeType: 'application/pdf', buffer: await makePdfBuffer() });
  await expect(page.locator('.redact-draw-area').first()).toBeVisible();

  await page.getByRole('toolbar', { name: 'PDF redaction' }).getByRole('button', { name: 'Blackout', exact: true }).click();
  const overlay = page.locator('.redact-draw-area').first();
  await overlay.scrollIntoViewIfNeeded();
  const area = await overlay.boundingBox();
  if (!area) throw new Error('PDF redaction overlay has no bounding box');
  await page.mouse.move(area.x + area.width * from[0], area.y + area.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * to[0], area.y + area.height * to[1], { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[class*="redact-box"]')).toHaveCount(1);
}

async function expectInViewport(page, locator, what) {
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${what} has no box`).not.toBeNull();
  expect(box.y, `${what} starts above the viewport`).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height, `${what} ends below the viewport`).toBeLessThanOrEqual(viewport.height);
}

/** Mid-document, where a person finishing from the toolbar usually is. */
const scrollMidDocument = (page) => page.evaluate(() => window.scrollTo(0, document.querySelector('.redact-draw-area').getBoundingClientRect().top + window.scrollY + 300));

test('toolbar Download opens the done strip on screen, on a desktop and on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWithOneBox(page, ABOVE_THE_TEXT);

  await scrollMidDocument(page);
  const toolbar = page.getByRole('toolbar', { name: 'PDF redaction' });
  const download = page.waitForEvent('download');
  await toolbar.getByRole('button', { name: 'Download', exact: true }).click();
  await download;

  const strip = page.locator('[data-redact-done-strip]');
  await expect(strip).toBeVisible();
  await expect(toolbar.getByRole('button', { name: 'Download', exact: true })).toContainText('Saved');
  await expect(strip.locator('[data-redact-done-result]')).toContainText('Saved');
  const rating = page.getByRole('dialog', { name: 'How did it go?' });
  await expect(rating).toBeVisible({ timeout: 5000 });

  // On a phone the message keeps to what was saved and what the check found; the next tools are under the pages (PDK-185).
  for (const { nextTools, ...size } of [{ width: 1440, height: 900, nextTools: 2 }, { width: 390, height: 844, nextTools: 0 }]) {
    await test.step(`on screen at ${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      await scrollMidDocument(page);
      await expectInViewport(page, strip.locator('[data-redact-done-result]'), 'the result');
      await expectInViewport(page, strip.locator('[data-redact-check-result="clear"]'), 'what the check found');
      await expect(strip.getByRole('button', { name: /Compress it|Sign it/ })).toHaveCount(nextTools);
      await expectInViewport(page, strip, 'the message');
      await expectInViewport(page, rating, 'the rating dialog');
    });
  }
  // One ask on the page. It is mounted in the bottom row and paints in the top layer.
  await expect(page.getByRole('dialog', { name: 'How did it go?' })).toHaveCount(1);
  // The bottom row has no before-download caption once saved.
  await expect(page.locator('[data-redact-count]')).toHaveCount(0);

  // Not now leaves the dialog without rating; the page underneath is usable again.
  await rating.getByRole('button', { name: 'Not now' }).click();
  await expect(rating).toHaveCount(0);
  await strip.getByRole('button', { name: 'Close' }).click();
  await expect(strip).toHaveCount(0);
});

test('a leftover beside the box is said in the message, and Show me goes to the check, on a desktop and on a phone (PDK-185)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openWithOneBox(page, HALF_A_WORD, { askedAlready: true });

  const toolbar = page.getByRole('toolbar', { name: 'PDF redaction' });
  const strip = page.locator('[data-redact-done-strip]');
  const check = page.locator('[data-saved-file-check]');
  const top = async (locator) => (await locator.boundingBox()).y;

  // 320 px is where the toolbar card is at its tallest.
  for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 640 }]) {
    await test.step(`at ${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      await scrollMidDocument(page);
      const download = page.waitForEvent('download');
      await toolbar.getByRole('button', { name: 'Download', exact: true }).click();
      await download;

      const showMe = strip.getByRole('button', { name: 'Show me' });
      await expect(strip.locator('[data-redact-check-result="look"]')).toContainText('1 thing to look at');
      await expectInViewport(page, strip, 'the message');
      expect((await showMe.boundingBox()).height).toBeGreaterThanOrEqual(44);
      // The close button is beside the text, on the first line's row.
      const closeBox = await strip.getByRole('button', { name: 'Close' }).boundingBox();
      const savedLine = await strip.locator('[data-redact-done-result] p').first().boundingBox();
      expect(savedLine.y, 'the Saved line starts below the close button').toBeLessThan(closeBox.y + closeBox.height);
      expect(savedLine.x + savedLine.width, 'the Saved line runs under the close button').toBeLessThanOrEqual(closeBox.x);

      await showMe.click();
      await expect(strip).toHaveCount(0);
      await expect(check).toBeFocused();
      const card = await page.locator('[data-tool-shell]').first().boundingBox();
      expect(await top(check), 'the check is under the toolbar').toBeGreaterThanOrEqual(card.y + card.height);
      await expectInViewport(page, check.locator('[data-check-term="Confidential"]'), 'the finding');

      // The top of the check peeking in is not the finding: the message is what still says it.
      await check.evaluate((section) => window.scrollBy(0, section.getBoundingClientRect().top - window.innerHeight + 100));
      await expect(strip).toBeVisible();
    });
  }
});
