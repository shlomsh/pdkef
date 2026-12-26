import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// PDK-267, PDK-271: the empty sheet draws the practice letter, and one press under it opens the letter in place.
// The PDF is asked for by the press, never by the visit.
test('one press on the letter opens it in the tool, and only the press asks for it', async ({ page }) => {
  const asked = [];
  page.on('request', (request) => { if (request.url().endsWith('/practice-letter.pdf')) asked.push(request.url()); });
  await page.goto('/redact/');
  await waitForIsland(page);
  const letter = page.getByRole('button', { name: 'Try it on this letter' });
  await expect.poll(() => page.locator('[data-letter-picture] img').first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  expect(asked).toEqual([]);

  await letter.click();
  await expect(page.locator('[data-redact-workspace-ready="true"]')).toBeVisible();
  await expect(page.locator('[data-tool-shell]')).toContainText('PDkef practice letter');
  expect(asked).toHaveLength(1);
  // The demo button belongs to the empty tool's first screen.
  await expect(page.locator('[data-video-offer="start"]')).toBeHidden();
});
