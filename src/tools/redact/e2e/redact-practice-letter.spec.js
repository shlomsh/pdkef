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

  // A failed letter says so without moving the button about to be pressed again.
  const before = await letter.boundingBox();
  await page.route('**/practice-letter.pdf', (route) => route.fulfill({ status: 503 }), { times: 1 });
  await letter.click();
  await expect(page.locator('[data-empty-state] [role="alert"]')).toBeVisible();
  const after = await letter.boundingBox();
  expect([after.x, after.width]).toEqual([before.x, before.width]);
  asked.length = 0;

  await letter.click();
  await expect(page.locator('[data-redact-workspace-ready="true"]')).toBeVisible();
  await expect(page.locator('[data-tool-shell]')).toContainText('PDkef practice letter');
  expect(asked).toHaveLength(1);
  // The demo button belongs to the empty tool's first screen.
  await expect(page.locator('[data-video-offer="start"]')).toBeHidden();
});
