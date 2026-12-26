import { test, expect } from '@playwright/test';

// The questions are a list to scan: every answer folded, in the page all the same for search engines,
// and opened from a press or the keyboard, any number at a time.
test('the questions on /redact/ start folded, and each opens on its own', async ({ page }) => {
  await page.goto('/redact/');
  const items = page.locator('.faq-item');
  expect(await items.count()).toBeGreaterThan(5);
  await expect(page.locator('.faq-item[open]')).toHaveCount(0);
  await expect(items.nth(0).locator('p')).toBeHidden();
  expect((await items.nth(0).locator('p').textContent()).trim()).not.toBe('');

  await items.nth(0).locator('summary').click();
  await expect(items.nth(0).locator('p')).toBeVisible();
  await items.nth(1).locator('summary').focus();
  await page.keyboard.press('Enter');
  await expect(items.nth(1).locator('p')).toBeVisible();
  await expect(items.nth(0).locator('p')).toBeVisible();
});
