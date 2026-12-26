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

// The sky over the story and the questions is the visitor's own, by their clock.
for (const [hour, sky, sun] of [[12, 'day', 'hidden'], [23, 'night', 'visible']]) {
  test(`at ${hour}:00 /redact/ shows a ${sky} sky in the story and the questions`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 5, 10, hour));
    await page.goto('/redact/');
    await expect(page.locator('html')).toHaveAttribute('data-sky', sky);
    const colour = (selector) => page.locator(selector).evaluate((el) => getComputedStyle(el).backgroundColor);
    const token = await page.evaluate((name) => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.background = `var(${name})`;
      return getComputedStyle(probe).backgroundColor;
    }, sky === 'day' ? '--color-sky' : '--color-night');
    expect(await colour('.rs-crop')).toBe(token);
    expect(await colour('.rq-night')).toBe(token);
    // The sun is the moon without its craters.
    await expect(page.locator('.rq .rs-crater')).toBeAttached();
    expect(await page.locator('.rq .rs-crater').evaluate((el) => getComputedStyle(el).display === 'none')).toBe(sun === 'hidden');
  });
}
