import { test, expect } from '@playwright/test';
import { waitForIsland } from '../../../../e2e/support/tool.js';
import { makeOverprintedTextPdf } from '../../../../e2e/support/pdf.js';

// RED-62: some forms draw a title twice, the second copy a hair to the side,
// to fake bold. Every reader of page words (Find, the note under a box) must
// see each word once, not "EEmmppllooyyee". Only a browser runs pdf.js's real
// text items and letters through both.

const TITLE = 'Employee Card';
const HEBREW_TITLE = 'כרטיס עובד';

const makeFixture = () => makeOverprintedTextPdf({ title: TITLE, hebrewTitle: HEBREW_TITLE });

async function openFixture(page) {
  await page.goto('/redact');
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#app').getByText('Choose file', { exact: true }).click();
  await (await chooser).setFiles({ name: 'overprinted.pdf', mimeType: 'application/pdf', buffer: await makeFixture() });
  await expect(page.locator('[class*="page-wrapper"]').first()).toBeVisible();
}

test('Find reads an overprinted title once', async ({ page }) => {
  await openFixture(page);
  await page.locator('[data-redact-find-toggle]').click();
  await page.locator('[data-redact-find-input]').fill('Employee');
  await expect(page.locator('[data-redact-find-status]')).toHaveText(/^1 of 2\b/); // and once on page 2
  await page.locator('[data-redact-find-input]').fill(HEBREW_TITLE);
  await expect(page.locator('[data-redact-find-status]')).toHaveText(/^1 of 1\b/);
});

test('a covered overprinted title is read as the words it says, so the same words are found elsewhere', async ({ page }) => {
  await openFixture(page);
  const toolbar = page.getByRole('toolbar', { name: 'PDF redaction' });
  await toolbar.getByRole('button', { name: 'Blackout', exact: true }).click();
  const overlay = page.locator('.redact-draw-area').first();
  await overlay.scrollIntoViewIfNeeded();
  const box = await overlay.boundingBox();
  if (!box) throw new Error('page overlay has no bounding box');
  // Title: baseline 330 of 400, 24pt, so about y 322..350 from the bottom.
  const at = (x, y) => ({ x: box.x + box.width * x, y: box.y + box.height * y });
  const from = at(30 / 300, (400 - 352) / 400);
  const to = at(230 / 300, (400 - 322) / 400);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[class*="redact-box"]')).toHaveCount(1);

  await expect(page.locator('[data-redact-places]')).toContainText('Also on page 2');
});
