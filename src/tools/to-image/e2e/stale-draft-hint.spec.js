import { test, expect } from '@playwright/test';

/* Production outage, 2026-11-29: a file handed to PDF to Image (or opened
   from a recent tile) becomes its "current" entry, so the head script set
   `html[data-draft-hint]`, which hides the empty state until a restore
   clears it. PDF to Image never restores, so nothing cleared it and the page
   opened blank: no dropzone, no subhead. Only a real page load runs the head
   script against real storage. */

test('a current-file pointer does not hide PDF to Image, which restores nothing', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pdf-toolkit:workspace:current:pdf-to-image', 'entry-1');
    localStorage.setItem('pdf-toolkit:workspace:recent-files', JSON.stringify([
      { id: 'entry-1', tool: 'pdf-to-image', fileName: 'report.pdf', fileType: 'application/pdf', savedAt: Date.now() },
    ]));
  });
  await page.goto('/pdf-to-image/');

  await expect(page.locator('html')).not.toHaveAttribute('data-draft-hint');
  await expect(page.locator('[data-empty-state]')).toBeVisible();
});
