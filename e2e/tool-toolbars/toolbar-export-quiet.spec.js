import { test, expect } from '@playwright/test';
import { waitForIsland } from '../support/tool.js';
import { drawn } from '../support/appTime.js';
import { makePdfBuffer } from '../support/pdf.js';

/* QUAL-27, Shlomi 2026-10-20: export is never filled in the toolbar. The
   toolbar is where you work; the completion row under the document is the
   call to action. Teal on a toolbar button means one thing, an armed tool.
   The case that started it is a restored draft: export became runnable with
   nobody asking, and Share and Download lit up on their own. So each tool
   places one whiteout, reloads, lets the draft restore, and then the
   toolbar's Share and Download must be enabled and wear exactly the plain
   button's colours. Sign and Redact share EditorExportActions and its sheet,
   so both are held to it, on a phone and on desktop, and Sign in Hebrew too. */

const makeFixture = () => makePdfBuffer(null, { size: [400, 500], title: false, lines: [{ text: 'Quiet export fixture', x: 40, y: 440, gray: null }] });

const tools = [
  { name: 'Sign', path: '/sign/?next=0', whiteout: 'Whiteout', share: 'Share', download: 'Download' },
  { name: 'Sign (Hebrew)', path: '/he/sign/?next=0', whiteout: 'טיפקס', share: 'שיתוף', download: 'הורדה' },
  { name: 'Redact', path: '/redact', whiteout: 'Whiteout', share: 'Share', download: 'Download' },
];
const VIEWPORTS = [{ width: 1440, height: 1000 }, { width: 390, height: 844 }];

const colours = (locator) => locator.evaluate((el) => {
  const s = getComputedStyle(el);
  return { background: s.backgroundColor, border: s.borderColor, color: s.color };
});

for (const tool of tools) {
  test(`${tool.name}: a restored draft leaves Share and Download plain`, async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', { configurable: true, value: async () => {} });
    });
    await page.setViewportSize(VIEWPORTS[0]);
    await page.goto(tool.path);
    await waitForIsland(page);
    const chooser = page.waitForEvent('filechooser');
    await page.locator('[data-tool-shell], main').getByText(/Choose file|בחירת קובץ/).first().click();
    await (await chooser).setFiles({ name: 'quiet-export.pdf', mimeType: 'application/pdf', buffer: await makeFixture() });

    const toolbar = page.locator('[role="toolbar"]').first();
    const pageArea = page.locator('[class*="page-wrapper"]').first();
    await expect(pageArea).toBeVisible();
    await toolbar.getByRole('button', { name: tool.whiteout, exact: true }).click();
    const area = await pageArea.boundingBox();
    await page.mouse.move(area.x + area.width * 0.3, area.y + area.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * 0.6, area.y + area.height * 0.4, { steps: 6 });
    await page.mouse.up();
    const download = toolbar.getByRole('button', { name: tool.download, exact: true });
    await expect(download).toBeEnabled();

    // Let the debounced save land, then come back with nothing asked for.
    // The marker, not the chip's text: that differs per language.
    await expect(page.locator('[data-draft-status="saved"]')).toBeVisible();
    const restored = page.locator('[role="toolbar"]').first();
    const share = restored.getByRole('button', { name: tool.share, exact: true });
    const restoredDownload = restored.getByRole('button', { name: tool.download, exact: true });
    for (const viewport of VIEWPORTS) {
      await test.step(`at ${viewport.width}px`, async () => {
        const at = `at ${viewport.width}px`;
        await page.setViewportSize(viewport);
        await page.reload();
        await expect(page.locator('[class*="page-wrapper"]').first()).toBeVisible();
        await expect(restoredDownload, `Download enabled ${at}`).toBeEnabled();
        await expect(share, `Share enabled ${at}`).toBeEnabled();
        // Without the restored whiteout there is no draft, and the colours below prove nothing.
        await expect(page.locator('[data-editor-element], [data-redact-box-id]'), `whiteout restored ${at}`).toHaveCount(1);
        await page.mouse.move(0, 0);
        // Nothing may light up, so finish any colour transition before reading once.
        await drawn(page);

        const plain = await colours(restored.getByRole('button', { name: tool.whiteout, exact: true }));
        const shareColours = await colours(share);
        const downloadColours = await colours(restoredDownload);
        // SIGN-49 / RED-73: Download is the one outlined control (its border or ring differs
        // from plain Whiteout), so it is held to "never filled" and the same text colour.
        // Sign and Redact wear the same strip finish.
        expect(shareColours, `Share wears the plain button ${at}`).toEqual(plain);
        expect(['rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'], `Download is never filled ${at}`).toContain(downloadColours.background);
        expect(downloadColours.color, `Download text matches the plain button ${at}`).toBe(plain.color);
      });
    }
  });
}
