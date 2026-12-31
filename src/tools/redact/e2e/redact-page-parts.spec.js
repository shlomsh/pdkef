import { test, expect } from '@playwright/test';
import { PAGE_BUTTONS, PAGE_SECTIONS } from '../lib/pageActions.ts';

// The island finds the page's parts and buttons by marks in the layout's own markup (pageActions.ts). A part renamed there
// would silently stop being counted, so each one has to be on the page.
test('every part and button of /redact/ that is counted is there', async ({ page }) => {
  await page.goto('/redact/');
  for (const [name, selector] of Object.entries(PAGE_SECTIONS)) await expect(page.locator(selector), name).toHaveCount(1);
  // Its buttons come with the notes, which a build without the ratings store has none of.
  const { browse_ratings: _notes, ...buttons } = PAGE_BUTTONS;
  for (const [name, selector] of Object.entries(buttons)) await expect(page.locator(selector).first(), name).toBeAttached();
});
