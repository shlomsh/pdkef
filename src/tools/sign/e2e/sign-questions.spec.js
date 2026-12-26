import { test, expect } from '@playwright/test';

// Sign has more questions than a list to scan can hold: the first few show, the rest wait behind one
// fold, and every answer is in the page for search engines either way.
test('the questions on /sign/ start folded, and the tail of the list opens on its own', async ({ page }) => {
  await page.goto('/sign/');
  const more = page.locator('.rq-more');
  const last = page.locator('.faq-item').last();
  await expect(page.locator('.rq details[open]')).toHaveCount(0);
  await expect(page.locator('.faq-item summary').first()).toBeVisible();
  await expect(last.locator('summary')).toBeHidden();
  expect((await last.locator('p').textContent()).trim()).not.toBe('');

  await more.locator('> summary').click();
  await expect(last.locator('summary')).toBeVisible();
  await expect(last.locator('p')).toBeHidden();
  await last.locator('summary').click();
  await expect(last.locator('p')).toBeVisible();
});
