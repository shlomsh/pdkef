import { test, expect } from '@playwright/test';
import { makePdfBuffer } from '../../../../e2e/support/pdf.js';
import { openTool } from '../../../../e2e/support/tool.js';

// PDK-227: the note under a box goes to the other places by moving the document under itself. What it says and does is
// `usePlaces.test.tsx`; here only the movement, which needs layout, a scrolling page and the sticky toolbar.

// The name on pages 1 and 3, at different heights, so page 3's has to be brought to where the note is.
const LINES = [['Dana Example', 600], ['Nothing here', 600], ['Seen: Dana Example', 90]];
const letter = () => makePdfBuffer(null, { title: false, pages: 3, size: [595, 842], lines: (i) => [{ text: LINES[i][0], x: 60, y: LINES[i][1], size: 16 }] });

test.describe('the note about the same words elsewhere (PDK-227)', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'layout guard, Chromium only');
  test.use({ viewport: { width: 1280, height: 800 } });

  /** The name on the first page, covered, which offers the note. */
  async function coverFirst(page) {
    const toolbar = await openTool(page, '/redact', {
      clearStorage: true, file: { name: 'letter.pdf', buffer: await letter() }, overlaySelector: '.redact-draw-area', toolbarName: 'PDF redaction',
    });
    await toolbar.getByRole('button', { name: 'Blackout', exact: true }).click();
    const sheet = page.locator('.redact-draw-area').first();
    const { x, y, width } = await sheet.boundingBox();
    const at = (px, fromTop) => [x + (px * width) / 595, y + (fromTop * width) / 595];
    await page.mouse.move(...at(50, 222));
    await page.mouse.down();
    await page.mouse.move(...at(170, 250), { steps: 6 });
    await page.mouse.up();

    const note = page.getByRole('group', { name: 'The same elsewhere in the file' });
    await expect(note).toContainText('Also on page 3');
    return { toolbar, note };
  }

  test('Show me on the question under Download brings the words into view, whether the note was closed or left behind there (PDK-186)', async ({ page }) => {
    const { toolbar, note } = await coverFirst(page);
    await note.getByRole('button', { name: 'Close' }).click();
    const question = page.locator('[data-redact-save-ask]');
    const words = page.locator('[data-redact-place-mark]');
    // The second time the note is still open at those words, and the person has scrolled away from it.
    for (const time of ['closed', 'left behind']) {
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      const download = toolbar.getByRole('button', { name: 'Download', exact: true });
      await download.click();
      await expect(question, time).toContainText('Still in 1 other place');
      // Under the toolbar card, by the button that was pressed.
      const [asked, card, button] = await Promise.all([question, toolbar, download].map((part) => part.boundingBox()));
      expect(asked.y, `${time}: under the toolbar`).toBeGreaterThanOrEqual(card.y + card.height);
      expect(asked.y - (card.y + card.height)).toBeLessThan(40);
      expect(asked.x + asked.width, `${time}: at the Download end`).toBeGreaterThan(button.x);

      await question.getByRole('button', { name: 'Show me' }).click();
      await expect(note, time).toContainText('2 of 2');
      await expect(words, time).toBeInViewport({ ratio: 1 });
      await expect(note, time).toBeInViewport({ ratio: 1 });
      await expect(note).not.toHaveCSS('position', 'fixed');
      const bar = await toolbar.boundingBox();
      expect((await words.boundingBox()).y, `${time}: clear of the toolbar`).toBeGreaterThan(bar.y + bar.height);
    }
  });

  test('Show me keeps the note still on the screen and brings the words to just above it', async ({ page }) => {
    const { toolbar, note } = await coverFirst(page);
    // Every frame of the way, not only where it ends.
    await note.evaluate((el) => {
      window.noteTops = [];
      const watch = () => { window.noteTops.push(el.getBoundingClientRect().top); requestAnimationFrame(watch); };
      watch();
    });
    await note.getByRole('button', { name: 'Show me' }).click();
    await expect(note).toContainText('2 of 2');
    await expect(note).not.toHaveCSS('position', 'fixed');

    const tops = await page.evaluate(() => window.noteTops);
    expect(Math.max(...tops) - Math.min(...tops), 'the note moved on the screen').toBeLessThan(2);
    const words = await page.locator('[data-redact-place-mark]').boundingBox();
    const under = await note.boundingBox();
    const bar = await toolbar.boundingBox();
    expect(under.y - (words.y + words.height), 'the words end just above the note').toBeGreaterThan(0);
    expect(under.y - (words.y + words.height)).toBeLessThan(24);
    expect(words.y, 'clear of the toolbar').toBeGreaterThan(bar.y + bar.height);
  });
});
