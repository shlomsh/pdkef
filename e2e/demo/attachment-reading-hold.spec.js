import { test, expect } from '@playwright/test';
import { TRACKS, stageLocator, scrollStory } from './heroDemoHelpers.js';

// The incoming chat is the story's handoff: it needs to remain readable
// after the message animation completes, before the attachment opens into
// the signing UI. This checks the rendered scroll positions rather than the
// private beat map, so a timing refactor cannot accidentally remove the hold.
test.use({ serviceWorkers: 'block' });

test('the completed permission-slip attachment holds before the PDF opens', async ({ page }) => {
  await page.goto('/');

  const stage = stageLocator(page, 'sign');
  await expect(stage).toBeVisible();

  // Wait for ScrollDriver to replace the no-JS completed-state default with
  // its live scroll position before sampling the track.
  await expect.poll(() => stage.evaluate((el) => el.style.getPropertyValue('--p-track'))).not.toBe('');

  const chat = stage.locator('[class*="chat-layer_"]');
  const form = stage.locator('[class*="form-layer_"]');

  // The message is there from the start, and the PDF stays closed while it is
  // read: it begins to open at 18% progress.
  await scrollStory(page, 'sign', 0.1);
  await expect(chat).toHaveCSS('opacity', '1');
  await expect(form).toHaveCSS('opacity', '0');

  // Once the hold has passed, the form is the sole visible story layer.
  await scrollStory(page, 'sign', 0.35);
  await expect(chat).toHaveCSS('opacity', '0');
  await expect(form).toHaveCSS('opacity', '1');
});

// A screen that opens or closes over another one stays solid, so two screens are
// never printed over each other.
test('screens slide over each other, never showing through', async ({ page }) => {
  await page.goto('/');
  const stage = stageLocator(page, 'sign');
  await expect.poll(() => stage.evaluate((el) => el.style.getPropertyValue('--p-track'))).not.toBe('');
  const chat = stage.locator('[class*="chat-layer_"]');
  const form = stage.locator('[class*="form-layer_"]');

  // Halfway through the slip opening.
  await scrollStory(page, 'sign', 0.23);
  await expect(chat).toHaveCSS('opacity', '1');
  await expect(form).toHaveCSS('opacity', '1');

  // Halfway away again, once signed, uncovering the chat.
  await scrollStory(page, 'sign', 0.91);
  await expect(chat).toHaveCSS('opacity', '1');
  await expect(form).toHaveCSS('opacity', '1');
});

// In Hebrew a screen slides in from the left, which made its clipping box a wider scroller: Chromium counted
// 0.26 and 0.12 of layout shift, though nothing a person sees had jumped.
test('the Hebrew story scrolls without a layout shift', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    window.__shift = 0;
    new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.__shift += entry.value; })
      .observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('/he/');
  for (const story of TRACKS) {
    await expect.poll(() => stageLocator(page, story).evaluate((el) => el.style.getPropertyValue('--p-track'))).not.toBe('');
    for (let progress = 0; progress <= 1; progress += 0.04) await scrollStory(page, story, progress);
  }
  expect(await page.evaluate(() => window.__shift)).toBeLessThan(0.05);
});
