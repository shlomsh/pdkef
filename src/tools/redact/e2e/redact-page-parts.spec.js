import { test, expect } from '@playwright/test';
import { PAGE_BUTTONS, PAGE_SECTIONS } from '../lib/pageActions.ts';

// The island finds the page's parts and buttons by marks in the layout's own markup (pageActions.ts). A part renamed there
// would silently stop being counted, so each one has to be on the page.
test('every part and button of /redact/ that is counted is there', async ({ page }) => {
  await page.goto('/redact/');
  for (const [name, selector] of Object.entries(PAGE_SECTIONS)) await expect(page.locator(selector), name).toHaveCount(1);
  for (const [name, selector] of Object.entries(PAGE_BUTTONS)) await expect(page.locator(selector).first(), name).toBeAttached();
});
