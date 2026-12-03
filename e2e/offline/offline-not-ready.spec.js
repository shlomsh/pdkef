import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../support/pdf.js';
import { waitForIsland } from '../support/tool.js';

// MEM-44: a first visit that goes offline before the service worker finished installing cannot load
// the lazy PDF engine chunk. That is not a bad file, and the person is told what actually happened.
const MESSAGE = "You're offline, and this tool hadn't finished getting ready to work offline. Connect once more, then open the file again.";

test.describe('offline before the worker installed (MEM-44)', () => {
  test.use({ serviceWorkers: 'block' });

  for (const route of ['/redact/', '/split/', '/merge/']) {
    test(`${route}: a file opened offline says the tool is not ready, not that the file is damaged`, async ({ page, context }) => {
      await page.goto(route);
      await waitForIsland(page);
      await context.setOffline(true);
      try {
        const buffer = await makePdfBuffer('not ready', { pages: 2 });
        await page.locator('input[type="file"]').first().setInputFiles({ name: 'not-ready.pdf', mimeType: 'application/pdf', buffer });
        const alerts = page.locator('[role="alert"]:visible');
        await expect(alerts.filter({ hasText: MESSAGE })).toBeVisible({ timeout: 30_000 });
        await expect(alerts.filter({ hasText: /may be damaged|could not be read/i })).toHaveCount(0);
      } finally {
        await context.setOffline(false);
      }
    });
  }
});
