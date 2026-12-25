import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../support/pdf.js';
import { waitForIsland } from '../support/tool.js';

/* PDK-239: a file sent on from a localized page opens that language's tool. The list of language
   pages is written into the page at build time, so only a built page can prove it is there. */
for (const [button, path] of [[0, '/he/compress/'], [1, '/he/sign/']]) {
  test(`a file merged on /he/merge/ is carried on to ${path}`, async ({ page }) => {
    await page.goto('/he/merge/');
    await waitForIsland(page);
    const files = await Promise.all(['first.pdf', 'second.pdf'].map(async (name) => ({
      name, mimeType: 'application/pdf', buffer: await makePdfBuffer(name),
    })));
    await page.locator('input[type="file"]').setInputFiles(files);
    await expect(page.locator('a[href^="blob:"]:visible').first()).toBeVisible({ timeout: 10_000 });
    await page.locator('[class*="handoff-button"]:visible').nth(button).click();
    await page.waitForURL((url) => url.pathname === path);
    await waitForIsland(page);
    await expect(page.locator('[data-tool-shell], [data-output-heading]').first()).toContainText('merged_first', { timeout: 10_000 });
  });
}
