import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/**
 * A form finished with the keyboard alone, on a desktop (PDK-122): Tab and Shift+Tab walk the fields and
 * the tick boxes, Enter goes to the next field, Space ticks and clears. Which element the browser's own
 * Tab lands on is what jsdom has no answer for. Before this, no tick box took focus, and once a field was
 * filled Shift+Tab walked the buttons of its options bar instead of going back, a field above ended up
 * behind the sticky toolbar, and two filled fields a fast hop apart traded focus until the page froze.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const PRACTICE_FORM = path.resolve(here, '..', '..', '..', '..', 'public', 'images', 'redaction-guide', 'sample.pdf');

/** Where focus is, on screen and not behind the toolbar: the printed spot's key. A filled field reads as the text in it. */
const focusedStop = (page) => page.evaluate(() => {
  const el = document.activeElement;
  const { x, y, height } = el.getBoundingClientRect();
  if (y < 0 || y + height > window.innerHeight) return `off screen at ${y}`;
  const over = document.elementsFromPoint(x + 2, y + height / 2).find((hit) => !hit.closest('[data-page-overlay]'));
  if (over && !over.closest('[data-page-wrapper]')) return `covered by: ${over.outerHTML.slice(0, 120)}`;
  if (el.matches('textarea[data-fill-input]')) return `text:${el.value}`;
  return el.getAttribute('data-tick-box') ?? el.getAttribute('data-fill-key') ?? `not a stop: ${el.outerHTML.slice(0, 120)}`;
});

test('a form is filled, walked back and ticked without a mouse', async ({ page }) => {
  await page.goto('/sign/');
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Choose file', { exact: true }).click();
  await (await chooser).setFiles({ name: 'practice-form.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(PRACTICE_FORM) });
  const boxes = page.locator('[data-page-overlay]').getByRole('checkbox');
  await expect(boxes).toHaveCount(2);

  const stops = await page.locator('[data-page-overlay]').locator('[data-fill-input], [data-tick-box]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-tick-box') ?? el.getAttribute('data-fill-key')));
  expect(stops).toHaveLength(12);
  const isBox = (key) => key.startsWith('box:');

  // Tab through all of it: a digit in every field, a tick in every box.
  await page.locator('[data-fill-input]').first().focus();
  for (const [i, key] of stops.entries()) {
    expect(await focusedStop(page)).toBe(key);
    await page.keyboard.press(isBox(key) ? 'Space' : `Digit${i % 10}`);
    if (i < stops.length - 1) await page.keyboard.press('Tab');
  }
  const marks = page.locator('[data-editor-mark]');
  await expect(marks).toHaveCount(2);
  await expect(boxes.and(page.locator('[aria-checked="true"]'))).toHaveCount(2);

  // Back over the filled form, then forward again: no button on the way, on either side.
  const filled = stops.map((key, i) => (isBox(key) ? key : `text:${i % 10}`));
  for (let i = stops.length - 2; i >= 0; i -= 1) {
    await page.keyboard.press('Shift+Tab');
    expect(await focusedStop(page)).toBe(filled[i]);
  }
  for (let i = 1; i < stops.length; i += 1) {
    await page.keyboard.press('Tab');
    expect(await focusedStop(page)).toBe(filled[i]);
  }

  // Past the last field: its options bar closes, and the first button on the way is Download.
  const openBar = page.locator('[data-editor-active] [data-editor-actions]');
  await expect(openBar).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-export-download="page"]')).toBeFocused();
  await expect(openBar).toHaveCount(0);

  // Enter goes from field to field, past the boxes; Space clears a tick.
  await page.locator('[data-fill-input]').first().focus();
  for (const text of filled.filter((key) => !isBox(key)).slice(1)) {
    await page.keyboard.press('Enter');
    expect(await focusedStop(page)).toBe(text);
  }
  // The options bar is still a key away, and Tab comes back from it.
  await page.keyboard.press('Alt+F10');
  const bar = page.locator('[data-editor-active] [data-editor-actions]');
  await expect(bar.locator('button').first()).toBeFocused();
  const bold = bar.getByTitle('Bold', { exact: true });
  await bold.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-editor-active] textarea')).toHaveCSS('font-weight', '700');
  await expect(bold).toBeFocused();
  await bar.locator('button').last().focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('[data-editor-active] textarea')).toBeFocused();

  await boxes.first().focus();
  await page.keyboard.press('Space');
  await expect(marks).toHaveCount(1);
  await expect(boxes.first()).toHaveAttribute('aria-checked', 'false');
  await expect(boxes.first()).toBeFocused();
});
