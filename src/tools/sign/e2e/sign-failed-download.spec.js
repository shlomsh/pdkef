import { test, expect } from '@playwright/test';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/**
 * PDK-297: a page's annotation list is damaged. pdf.js shows the page, pdf-lib stops on the list. A list that can be
 * mended downloads. One that cannot says so on the screen the person is looking at: the message used to sit under the
 * last page, and one person pressed Download 19 times. Layout, so only a browser can prove it.
 */
test.use({ serviceWorkers: 'block' });

async function openWithList(page, list) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 4; i += 1) doc.addPage([595, 842]);
  const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 9, 9] }));
  doc.getPages()[0].node.set(PDFName.of('Annots'), doc.context.register(PDFName.of('LIST')));
  const text = Buffer.from(await doc.save({ useObjectStreams: false })).toString('latin1');
  const buffer = Buffer.from(text.replace(/\/LIST\s+(?=endobj)/, () => `${list.replace('A', String(link))}\n`), 'latin1');
  await page.goto('/sign/?next=0');
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('Choose file', { exact: true }).click();
  await (await chooser).setFiles({ name: 'agreement.pdf', mimeType: 'application/pdf', buffer });
  await expect(page.locator('[class*="page-wrapper"]').first()).toBeVisible();
}

const pressDownload = (page) => page.getByRole('button', { name: 'Download', exact: true }).first().click();

test('a list with a readable entry is mended, and the file downloads', async ({ page }) => {
  await openWithList(page, '[A foo]');
  const download = page.waitForEvent('download');
  await pressDownload(page);
  expect((await download).suggestedFilename()).toBe('signed_agreement.pdf');
});

test('a list that cannot be mended says the file is the problem, on screen', async ({ page }) => {
  await openWithList(page, '[<< /Type /Annot /Subtype /Link /Rect [0 0 9 9] >> foo]');
  await pressDownload(page);
  const alert = page.getByRole('alert').filter({ hasText: 'Something inside this PDF keeps it from being saved' });
  await expect(alert).toBeInViewport({ ratio: 1 });
});
