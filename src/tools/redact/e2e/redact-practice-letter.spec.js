import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';

// PDK-267: the empty sheet shows the practice letter, and one press opens it, in place, ready to redact.
// The PDF is asked for by the press, never by the visit.
test('one press on the letter opens it in the tool, and only the press asks for it', async ({ page }) => {
  const asked = [];
  page.on('request', (request) => { if (request.url().endsWith('/practice-letter.pdf')) asked.push(request.url()); });
  await page.goto('/redact/');
  await waitForIsland(page);
  const letter = page.getByRole('button', { name: 'Try it on this letter' });
  await expect.poll(() => letter.locator('img').first().evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  expect(asked).toEqual([]);

  await letter.click();
  await expect(page.locator('[data-redact-workspace-ready="true"]')).toBeVisible();
  await expect(page.locator('[data-tool-shell]')).toContainText('PDkef practice letter');
  expect(asked).toHaveLength(1);
  // The first screen's last row belongs to the empty tool.
  await expect(page.locator('[data-video-offer="start"]')).toBeHidden();
});
