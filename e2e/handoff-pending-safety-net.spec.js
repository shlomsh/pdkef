import { test, expect } from '@playwright/test';

// HERO-02 safety net: html[data-handoff-pending] hides the tool column until the island releases it.
// If the island never runs (an uncached chunk offline, a script error) nothing removes the attribute,
// so ToolPageLayout.astro's CSS must bring the page back on its own. jsdom has no animation clock.

test.use({ serviceWorkers: 'block' });

test('a pending marker with the island blocked still reveals the page within 7s', async ({ page }) => {
  await page.route(/\/(?:_astro|site|shared)\/[^/]+\.js$/, (route) => route.abort());
  await page.addInitScript(() => {
    try { sessionStorage.setItem('pdkef:handoff-pending:compress', '1'); } catch { /* private mode */ }
  });
  // Recorded on the first frame that draws the column: a later read can come after the CSS reveal.
  await page.addInitScript(() => {
    const record = () => {
      const column = document.querySelector('.tool-stage main');
      if (column) window.__firstVisibility = getComputedStyle(column).visibility;
      else requestAnimationFrame(record);
    };
    requestAnimationFrame(record);
  });
  await page.setViewportSize({ width: 1440, height: 820 });
  await page.goto('/compress/');
  const main = page.locator('.tool-stage main').first();
  await expect(page.locator('html')).toHaveAttribute('data-handoff-pending', '1');
  await expect.poll(() => page.evaluate(() => window.__firstVisibility), 'hidden at first').toBe('hidden');
  // The default reads settle to one a second, so on a slow runner the last can land before the 6s reveal and the next after 7s.
  await expect.poll(() => main.evaluate((el) => getComputedStyle(el).visibility), { timeout: 7000, intervals: [250] }).toBe('visible');
});
