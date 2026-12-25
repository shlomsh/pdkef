import { test, expect } from '@playwright/test';

// DEBT-35 / MEM-19: a page names the commit it was built from, so an error or a usage count can be tied to
// one build. The commit travels in a `Server-Timing: build;desc="<sha7>"` response header set by
// middleware.ts and is read back off the navigation entry when an event is sent; no page's HTML carries
// it. `astro preview` runs no middleware, so the spec adds the header to the /merge/ document itself and
// proves the part only a browser can: the header reaches the page's navigation entry in the shape
// `parseBuildCommit` reads. Events go only to the analytics address, which a preview build does not have, so
// the rest is unit tests: the header (middleware.test.ts), and the event that carries it (productAnalytics.test.ts).

const COMMIT = 'abc1234';

test('the navigation entry carries the commit from the Server-Timing header, and the HTML carries none', async ({ page }) => {
  await page.route('**/merge/', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'server-timing': `build;desc="${COMMIT}"` } });
  });
  await page.goto('/merge/');

  await expect(page.locator('meta[name="pdkef-build"]')).toHaveCount(0);
  const timing = await page.evaluate(() => performance.getEntriesByType('navigation')[0].serverTiming.map(({ name, description }) => ({ name, description })));
  expect(timing).toContainEqual({ name: 'build', description: COMMIT });
});
