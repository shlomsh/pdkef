import { test, expect } from '@playwright/test';

// DEBT-35 / MEM-19: a page names the commit it was built from, so an error or a usage count can be tied to
// one build. The commit travels in a `Server-Timing: build;desc="<sha7>"` response header set by
// middleware.ts and is read back off the navigation entry when a beacon is sent; no page's HTML carries
// it. `astro preview` runs no middleware, so the spec adds the header to the /merge/ document itself and
// proves the rest of the chain (header to performance entry to beacon) in a production bundle. The
// middleware half is a unit test (src/site-lib/middleware.test.ts).
// Since PDK-147 error reports go to the analytics host only, which a preview build without its address
// does not send to; the same build reader (`parseBuildCommit`) feeds the page-view beacon to /api/report,
// so that beacon carries the proof. `toExceptionEvent` turning a report's build into the error's release
// is a unit test (src/lib/telemetry/exceptionEvent.test.ts).

const COMMIT = 'abc1234';

test('a page view carries the commit from the Server-Timing header, and the HTML carries none', async ({ page }) => {
  await page.route('**/merge/', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), 'server-timing': `build;desc="${COMMIT}"` } });
  });
  await page.route('**/api/report', (route) => route.fulfill({ status: 204 }));
  const isPageView = (request) => {
    if (new URL(request.url()).pathname !== '/api/report') return false;
    try {
      return JSON.parse(request.postData() ?? 'null')?.name === 'tool_page_viewed';
    } catch {
      // expected: a body that is not JSON is not the beacon this test waits for
      return false;
    }
  };
  const beacon = page.waitForRequest(isPageView);
  await page.goto('/merge/');

  await expect(page.locator('meta[name="pdkef-build"]')).toHaveCount(0);
  const view = JSON.parse((await beacon).postData() ?? 'null');
  expect(view).toMatchObject({ name: 'tool_page_viewed', properties: { tool: 'merge' } });
  expect(view.properties.build).toBe(COMMIT);
});
