import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { waitForIsland } from '../../../../e2e/support/tool.js';
import { tapOnce } from '../../../../e2e/support/touch.js';

/**
 * SIGN-45 (SIGN-45, docs/sign-fill-mode.md "Taps"): nothing is
 * armed by default. With no tool picked, the Text button is not pressed and a
 * click or tap on the page, blank or on a detected fill line, creates no text,
 * focuses no input and opens no keyboard. Pressing Text arms it (the same tap
 * on the fill line now types there); pressing it again disarms it. Text placed
 * earlier stays editable by clicking it. Real focus and hit-testing, so jsdom
 * cannot prove it. Run on the practice form, at desktop size and phone size.
 */

test.use({ serviceWorkers: 'block' });

const here = path.dirname(fileURLToPath(import.meta.url));
const PRACTICE_FORM = path.resolve(here, '..', '..', '..', '..', 'public', 'images', 'redaction-guide', 'sample.pdf');

const PROFILES = [
  ['desktop', { viewport: { width: 1280, height: 900 } }],
  ['phone 390x844', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
];

async function openFillMode(page, route = '/sign/?next=1') {
  await page.goto(route);
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Choose file', { exact: true }).click();
  await (await chooser).setFiles({
    name: 'practice-form.pdf',
    mimeType: 'application/pdf',
    buffer: fs.readFileSync(PRACTICE_FORM),
  });
  await expect(page.locator('[class*="page-overlay"]').first()).toBeVisible();
  await expect(page.locator('[data-fill-input]').first()).toBeVisible({ timeout: 15_000 });
}

const textButton = (page) =>
  page.getByRole('toolbar', { name: 'PDF annotations' }).getByRole('button', { name: 'Text', exact: true });
const elementCount = (page) => page.locator('[data-editor-element]').count();
const typingInProgress = (page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
  });

/** Click (desktop) or tap (phone) at the centre of a locator. */
async function press(page, locator, isTouch) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error('target has no bounding box');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (isTouch) await tapOnce(page, { x, y });
  else await page.mouse.click(x, y);
}

/** A blank spot on the page: the bottom-right corner of the first page overlay. */
async function blankSpot(page) {
  const overlay = page.locator('[class*="page-overlay"]').first();
  await overlay.scrollIntoViewIfNeeded();
  const box = await overlay.boundingBox();
  return { x: box.x + box.width * 0.92, y: box.y + box.height * 0.96 };
}

for (const [label, profile] of PROFILES) {
  test.describe(`SIGN-45 nothing armed, ${label}`, () => {
    test.use(profile);
    const isTouch = !!profile.hasTouch;

    test('nothing is armed at first; Text arms and the same tap on the fill line types there; pressing Text again disarms', async ({ page }) => {
      await openFillMode(page);
      const line = page.locator('[data-fill-input]').first();

      await test.step('a tap on blank page or a fill line makes no text', async () => {
        await expect(textButton(page)).toHaveAttribute('aria-pressed', 'false');
        const untouched = await elementCount(page);

        const spot = await blankSpot(page);
        if (isTouch) await tapOnce(page, spot);
        else await page.mouse.click(spot.x, spot.y);
        await press(page, line, isTouch);

        expect(await elementCount(page)).toBe(untouched);
        expect(await typingInProgress(page)).toBe(false);
        await expect(textButton(page)).toHaveAttribute('aria-pressed', 'false');
      });
      const before = await elementCount(page);

      await textButton(page).click();
      await expect(textButton(page)).toHaveAttribute('aria-pressed', 'true');
      await press(page, line, isTouch);
      await expect.poll(() => typingInProgress(page)).toBe(true);
      await page.keyboard.type('Ann');

      await page.keyboard.press('Escape');
      await expect.poll(() => elementCount(page)).toBeGreaterThan(before);
      // Typing disarmed Text (one-shot). Arm it again, let the double-tap window
      // (toolArming.js) pass on the page's own clock, then press it once more.
      await textButton(page).click();
      await expect(textButton(page)).toHaveAttribute('aria-pressed', 'true');
      const armedAt = await page.evaluate(() => performance.now());
      await page.waitForFunction((t) => performance.now() > t + 1000, armedAt);
      await textButton(page).click();
      await expect(textButton(page)).toHaveAttribute('aria-pressed', 'false');

      const after = await elementCount(page);
      await press(page, page.locator('[data-fill-input]').nth(1), isTouch);
      expect(await elementCount(page)).toBe(after);
      expect(await typingInProgress(page)).toBe(false);
    });

    test('a double press locks Text, so two fill lines in a row each take text', async ({ page }) => {
      await openFillMode(page);
      const before = await elementCount(page);
      if (isTouch) {
        await textButton(page).tap();
        await textButton(page).tap();
      } else {
        await textButton(page).dblclick();
      }
      await expect(textButton(page)).toHaveAttribute('aria-pressed', 'true');

      // Moving to the next line commits the last one; Escape (which also
      // disarms, by design) only ends the run.
      for (const [i, word] of [[0, 'Ann'], [1, 'Lee']]) {
        await press(page, page.locator('[data-fill-input]').nth(i), isTouch);
        await expect.poll(() => typingInProgress(page)).toBe(true);
        await page.keyboard.type(word);
        await expect(textButton(page)).toHaveAttribute('aria-pressed', 'true');
      }
      await page.keyboard.press('Escape');
      await expect.poll(() => elementCount(page)).toBe(before + 2);
    });

    test('text placed earlier stays editable by clicking it with nothing armed', async ({ page }) => {
      await openFillMode(page);
      await textButton(page).click();
      await press(page, page.locator('[data-fill-input]').first(), isTouch);
      await expect.poll(() => typingInProgress(page)).toBe(true);
      await page.keyboard.type('Ann');
      await page.keyboard.press('Escape');
      if ((await textButton(page).getAttribute('aria-pressed')) === 'true') await textButton(page).click();
      await expect(textButton(page)).toHaveAttribute('aria-pressed', 'false');

      const placed = page.locator('[data-editor-element]').filter({ has: page.locator('textarea') }).first();
      await expect(placed.locator('textarea')).toHaveValue('Ann');
      const before = await elementCount(page);
      await press(page, placed, isTouch);
      await expect.poll(() => typingInProgress(page)).toBe(true);
      expect(await elementCount(page)).toBe(before);
      await expect(placed.locator('textarea')).toHaveValue('Ann');
    });
  });
}

/** The text a downloaded PDF really holds. */
async function downloadedText(download) {
  const data = new Uint8Array(fs.readFileSync(await download.path()));
  const wasmUrl = new URL('../../../../node_modules/pdfjs-dist/wasm/', import.meta.url).href;
  const task = getDocument({ data, wasmUrl });
  const { items } = await (await (await task.promise).getPage(1)).getTextContent();
  await task.destroy();
  return items.map((item) => item.str).join(' ');
}

/**
 * PDK-208: what a person types is safe while they type it. One journey on the page people use
 * (`/sign/`, no switch in the address), because it needs what jsdom has not got: a real reload
 * over real browser storage, and a real press whose blur, render, click and after-paint effects
 * run in the browser's own order. The rules themselves are unit tests (PdfWorkspace.test.tsx,
 * useExportRun.test.tsx).
 */
test('PDK-208: text in the field still being typed in survives a reload, and is in the file after one press on Download', async ({ page }) => {
  await openFillMode(page, '/sign/');
  await textButton(page).click();
  await press(page, page.locator('[data-fill-input]').first(), false);
  await page.keyboard.type('Ann');
  await page.keyboard.press('Enter');
  await page.keyboard.type('123456789');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Lee');
  await expect(page.locator('[data-tool-shell]').getByText('Draft saved')).toBeVisible({ timeout: 10_000 });

  await page.reload();
  const filled = page.locator('[data-editor-element] textarea');
  await expect(filled.first()).toBeVisible({ timeout: 15_000 });
  expect(await filled.evaluateAll((boxes) => boxes.map((box) => box.value))).toEqual(['Ann', '123456789', 'Lee']);

  await textButton(page).click();
  await press(page, page.locator('input[data-fill-input]').first(), false);
  await page.keyboard.type('Rome');
  const file = page.waitForEvent('download', { timeout: 10_000 });
  await press(page, page.getByRole('toolbar', { name: 'PDF annotations' }).getByRole('button', { name: 'Download', exact: true }), false);
  expect(await downloadedText(await file)).toContain('Rome');
});
