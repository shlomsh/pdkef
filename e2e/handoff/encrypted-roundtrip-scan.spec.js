import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { openTool, waitForIsland } from '../support/tool.js';

/* PDK-45: a PDF that needs a password goes from Scan to Unlock and comes back as pages. Same shape as
   encrypted-roundtrip-compress.spec.js; Scan's own part is that it draws the file with pdf.js and takes
   the way back through its several-files intake. */

const locked = readFileSync(new URL('../../src/lib/__fixtures__/encrypted/needs-password.pdf', import.meta.url));

test('a file that needs a password goes to Unlock from Scan and comes back as pages', async ({ page }) => {
  await page.addInitScript(() => localStorage.clear());
  await openTool(page, '/scan-to-pdf/');
  await page.locator('input[type=file]:not([capture])').first().setInputFiles({ name: 'needs-password.pdf', mimeType: 'application/pdf', buffer: locked });

  await expect(page.getByRole('heading', { name: 'This PDF has a password' })).toBeVisible();
  await page.getByRole('button', { name: 'Unlock it' }).click();

  await page.waitForURL(/\/unlock\/?(?:\?.*)?$/);
  await waitForIsland(page);
  await page.getByLabel('PDF password').fill('u');
  await page.getByRole('button', { name: 'Unlock PDF' }).click();
  await page.getByRole('button', { name: 'Continue in Scan' }).click();

  await page.waitForURL(/\/scan-to-pdf\/?(?:\?.*)?$/);
  await waitForIsland(page);
  await expect(page.locator('[data-table-page]').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-needs-unlock]')).toHaveCount(0);
});
