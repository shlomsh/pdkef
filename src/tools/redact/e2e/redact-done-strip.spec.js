import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// RED-66: the toolbar Download finishes where the person is looking. The strip
// hangs under the sticky toolbar card, so whether the result, both hand-offs and
// the rating dialog (SEO-55) are on screen after a click is real layout (the card's sticky
// offset, the strip's absolute placement, the phone toolbar's height), which
// jsdom cannot measure.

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
  await page.locator('#app').getByText('Choose file', { exact: true }).click();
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
  // The save's bar hangs where the message will, and is gone too soon to look for: keep what it said.
  await page.evaluate(() => {
    window.__saveSaid = [];
    new MutationObserver(() => {
      const bar = document.querySelector('[data-redact-saving-strip] [role="progressbar"]');
      if (bar) window.__saveSaid.push([Number(bar.getAttribute('aria-valuenow')), bar.getAttribute('aria-valuetext'), bar.getAnimations({ subtree: true }).length]);
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  // PDK-249: whatever moves without end, in view or not, has the browser draw the page again all through the save.
  const moving = () => page.evaluate(() => {
    document.documentElement.dataset.sky = 'day';
    return document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getTiming().iterations === Infinity).map((a) => a.animationName);
  });
  expect(await moving()).toEqual([]);
  // The clouds are tied to the scrolling, not merely still.
  expect(await page.evaluate(() => [...document.querySelectorAll('.rs-cloud')].flatMap((c) => c.getAnimations()).filter((a) => a.timeline instanceof ViewTimeline).length)).toBeGreaterThan(0);
  await toolbar.getByRole('button', { name: 'Download', exact: true }).click();
  await download;
  const said = await page.evaluate(() => window.__saveSaid);
  const shares = said.map(([share]) => share);
  expect(shares).toEqual([...shares].sort((a, b) => a - b));
  // A save this short can end before its second drawing: what each step says is RedactWorkspaceToolbar.test.tsx's.
  expect(said[0][1]).toContain('%');
  expect(said.map(([, , moves]) => moves), 'the bar steps, it never glides or shimmers').toEqual(said.map(() => 0));

  const strip = page.locator('[data-redact-done-strip]');
  await expect(strip).toBeVisible();
  await expect(page.locator('[data-redact-saving-strip]')).toHaveCount(0);
  await expect(toolbar.getByRole('button', { name: 'Download', exact: true })).toContainText('Saved');
  await expect(strip.locator('[data-redact-done-result]')).toContainText('Saved');
  const rating = page.getByRole('dialog', { name: 'How did we do?' });
  await expect(rating).toBeVisible({ timeout: 5000 });

  // PDK-186: the dialog covers the message, so it says what the message says, and the stars are still in reach.
  await expect(rating.locator('[data-rating-lead]')).toContainText('Saved to your device');
  // On a phone the message keeps to what was saved; the next tools are under the pages (PDK-185).
  for (const { nextTools, ...size } of [{ width: 1440, height: 900, nextTools: 2 }, { width: 390, height: 844, nextTools: 0 }]) {
    await test.step(`on screen at ${size.width}x${size.height}`, async () => {
      await page.setViewportSize(size);
      await scrollMidDocument(page);
      await expectInViewport(page, strip.locator('[data-redact-done-result]'), 'the result');
      await expectInViewport(page, strip.locator('[data-redact-look]'), 'what to do with the copy');
      await expect(strip.getByRole('button', { name: /Compress it|Sign it/ })).toHaveCount(nextTools);
      await expectInViewport(page, strip, 'the message');
      await expectInViewport(page, rating, 'the rating dialog');
    });
  }
  // One ask on the page. It is mounted in the bottom row and paints in the top layer.
  await expect(page.getByRole('dialog', { name: 'How did we do?' })).toHaveCount(1);
  // The bottom row has no before-download caption once saved.
  await expect(page.locator('[data-redact-count]')).toHaveCount(0);

  // Not now leaves the dialog without rating; the page underneath is usable again.
  await rating.getByRole('button', { name: 'Not now' }).click();
  await expect(rating).toHaveCount(0);
  await strip.getByRole('button', { name: 'Close' }).click();
  await expect(strip).toHaveCount(0);
});

test('the message keeps its text clear of the close button, also on the narrowest phone (PDK-185)', async ({ page }) => {
  await openWithOneBox(page, HALF_A_WORD, { askedAlready: true });
  await page.setViewportSize({ width: 320, height: 640 });
  await scrollMidDocument(page);
  const download = page.waitForEvent('download');
  await page.getByRole('toolbar', { name: 'PDF redaction' }).getByRole('button', { name: 'Download', exact: true }).click();
  await download;
  const strip = page.locator('[data-redact-done-strip]');
  await expectInViewport(page, strip, 'the message');
  // The close button is beside the text, on the first line's row.
  const closeBox = await strip.getByRole('button', { name: 'Close' }).boundingBox();
  const savedLine = await strip.locator('[data-redact-done-result] p').first().boundingBox();
  expect(savedLine.y, 'the Saved line starts below the close button').toBeLessThan(closeBox.y + closeBox.height);
  expect(savedLine.x + savedLine.width, 'the Saved line runs under the close button').toBeLessThanOrEqual(closeBox.x);
});
