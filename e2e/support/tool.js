// One tool-page opener for the e2e specs (ARCH-77).
import { expect } from '@playwright/test';
import { clearStorageKeepingRatingQuiet } from './rating.js';

/**
 * Waits for the tool's own `client:load` island (in `#app`), not the rating board's or the Redact page's demo button, or on a page with no tool the first one (or in a scope such as
 * a second tab's page) to hydrate.
 * @param {import('@playwright/test').Page} page
 */
export async function waitForIsland(page) {
  await page.locator(':is([data-tool-page] #app, body:not(:has([data-tool-page]))) astro-island[client="load"]:not([ssr])').first().waitFor();
}

/**
 * Opens a tool route and waits for its island to hydrate.
 * @param {import('@playwright/test').Page} page
 * @param {string} route
 * @param {object} [opts]
 * @param {boolean} [opts.clearStorage]  Clear localStorage before the page loads.
 * @param {{ name: string, buffer: Buffer }} [opts.file]  Choose this PDF through the file chooser.
 * @param {string} [opts.overlaySelector]  Wait for this selector once the file is open.
 * @param {string} [opts.toolbarName]  Return the toolbar with this accessible name.
 * @param {boolean} [opts.expectToolbar]  Wait for any `[role="toolbar"]` to be visible.
 */
export async function openTool(page, route, { clearStorage = false, file, overlaySelector, toolbarName, expectToolbar = false } = {}) {
  if (clearStorage) {
    await clearStorageKeepingRatingQuiet(page);
  }
  await page.goto(route);
  await waitForIsland(page);
  if (file) {
    const fileChooserPromise = page.waitForEvent('filechooser');
    // Inside the tool: the Redact page's scroll story has a Choose file of its own.
    await page.locator('#app').getByText('Choose file', { exact: true }).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles({ name: file.name, mimeType: 'application/pdf', buffer: file.buffer });
  }
  if (overlaySelector) await page.locator(overlaySelector).first().waitFor();
  if (expectToolbar) await expect(page.locator('[role="toolbar"]')).toBeVisible();
  if (toolbarName) return page.getByRole('toolbar', { name: toolbarName });
  return undefined;
}
