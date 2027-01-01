import { expect, test } from '@playwright/test';

// The page script that notes a visit's start runs only in the build: without it, everyone a guide brings reads as `unknown`.
test('a guide opened from a search is still the start of the visit in the tool it leads to', async ({ page }) => {
  await page.goto('/remove-camscanner-watermark-from-pdf/', { referer: 'https://www.google.com/' });
  await page.locator('main a[href^="/redact/"]').first().click();
  await page.waitForURL('**/redact/**');
  expect(await page.evaluate(() => sessionStorage.getItem('pdkef:visit-start')))
    .toBe('["https://www.google.com/","/remove-camscanner-watermark-from-pdf/"]');
});
