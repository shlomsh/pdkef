import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { waitForIsland } from '../../../../e2e/support/tool.js';
import { makeAnnotatedAttachmentPdf } from '../../../../e2e/support/pdf.js';

// RED-60: "Remove it" takes a comment with the deleted words out of the saved copy, but the
// next Download is made again from the original file and the work in the
// editor, so a removal has to be part of that work or it comes back. Only a
// browser runs the whole chain (real export, real check, real removal, real
// second export), so this is the one guard for it. The comment is the kind
// RED-59's "every download drops document details and attachments" does not
// cover. Since RED-59's re-plan the attachment is kept unless the person deletes it in Review.

/** The words the test deletes from the page, left in a comment. */
const NOTE = 'SECRET 123';
const ATTACHMENT = 'original-unredacted.pdf';

const makeFixture = () => makeAnnotatedAttachmentPdf({ note: NOTE, attachment: ATTACHMENT });

async function savedPdf(download) {
  const savedPath = await download.path();
  if (!savedPath) throw new Error('Playwright did not retain the downloaded PDF');
  return PDFDocument.load(fs.readFileSync(savedPath), { updateMetadata: false });
}
const hasNote = (doc) => {
  const annots = doc.getPage(0).node.Annots();
  return !!annots && annots.asArray().some((ref) => doc.context.lookup(ref).lookup(PDFName.of('Contents'))?.decodeText?.() === NOTE);
};
const hasAttachment = (doc) => {
  const names = doc.catalog.lookup(PDFName.of('Names'));
  return !!names?.lookup(PDFName.of('EmbeddedFiles'));
};

test('a place removed from the saved file stays removed on the next Download', async ({ page }) => {
  await page.goto('/redact');
  await waitForIsland(page);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#app').getByText('Choose file', { exact: true }).click();
  await (await chooser).setFiles({ name: 'remove-sticks.pdf', mimeType: 'application/pdf', buffer: await makeFixture() });
  await expect(page.locator('[class*="page-wrapper"]').first()).toBeVisible();

  const toolbar = page.getByRole('toolbar', { name: 'PDF redaction' });
  await toolbar.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.locator('[class*="delete-candidate"][title*="SECRET 123"]').click();
  const download = () => toolbar.getByRole('button', { name: 'Download', exact: true }).click();

  const question = page.locator('[data-redact-save-ask]');
  const [first] = await Promise.all([page.waitForEvent('download'), download()]);
  expect(hasNote(await savedPdf(first)), 'the file is saved at once, and the note says what is left').toBe(true);
  await expect(question).toContainText('Still in a comment, page 1', { timeout: 15_000 });
  const [removed] = await Promise.all([page.waitForEvent('download'), question.getByRole('button', { name: 'Remove it', exact: true }).click()]);
  const firstDoc = await savedPdf(removed);
  expect(hasNote(firstDoc), 'Remove it took the comment out').toBe(false);
  // RED-59: the file's details, attachments included, stay as they came unless the person changes them.
  expect(hasAttachment(firstDoc), 'the first download kept the attached file').toBe(true);

  const [again] = await Promise.all([page.waitForEvent('download'), download()]);
  const againDoc = await savedPdf(again);
  expect.soft(hasNote(againDoc), 'the removed comment came back on the next Download').toBe(false);
  expect.soft(hasAttachment(againDoc), 'the next Download still keeps the attached file').toBe(true);

  // RED-60: the removal is part of the saved work, so it survives a reload too.
  await expect(page.locator('[data-tool-shell]').getByText('Draft saved')).toBeVisible({ timeout: 10_000 });
  await page.reload();
  await waitForIsland(page);
  await expect(page.getByText('1 deletion').first()).toBeVisible({ timeout: 10_000 });
  const [afterReload] = await Promise.all([page.waitForEvent('download'), download()]);
  const reloadedDoc = await savedPdf(afterReload);
  expect(hasNote(reloadedDoc), 'the removed comment came back after a reload').toBe(false);

  await toolbar.getByRole('button', { name: 'Undo', exact: true }).click();
  const [afterUndo] = await Promise.all([page.waitForEvent('download'), download()]);
  await expect(question).toContainText('Still in a comment, page 1', { timeout: 15_000 });
  expect(hasNote(await savedPdf(afterUndo)), 'Undo did not bring the comment back').toBe(true);
});
