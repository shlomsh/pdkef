import { test, expect } from '@playwright/test';
import { makePdfBuffer as buildPdf } from '../../../../e2e/support/pdf.js';
import { waitForIsland } from '../../../../e2e/support/tool.js';

/**
 * SIGN-30: double-clicking a Sign toolbar tool must lock it armed across
 * repeated placements, with a real mouse (Whiteout is in
 * e2e/tool-toolbars/toolbar-double-click-lock-timed.spec.js). jsdom cannot prove this - it needs
 * a real double-click (native `detail` click counting) and real rendered
 * button positions, which is exactly what a layout shift between the two
 * clicks of a double-click would break.
 */

const makePdfBuffer = () => buildPdf(null, { title: false, lines: [{ text: 'Sign tool e2e fixture' }] });

async function openSignTool(page) {
  await page.goto('/sign/?next=0');
  await waitForIsland(page);
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.getByText('Choose file', { exact: true }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: 'sign-e2e.pdf',
    mimeType: 'application/pdf',
    buffer: await makePdfBuffer(),
  });
  await expect(page.locator('[class*="page-overlay"]')).toBeVisible();
}

function toolbar(page) {
  return page.getByRole('toolbar', { name: 'PDF annotations' });
}

function toolButton(page, name) {
  return toolbar(page).getByRole('button', { name, exact: true });
}

function lockSwitch(page) {
  return page.getByRole('switch');
}

async function clickOverlayAt(page, xRatio, yRatio) {
  const overlay = page.locator('[class*="page-overlay"]').first();
  await overlay.scrollIntoViewIfNeeded();
  const box = await overlay.boundingBox();
  await overlay.click({ position: { x: box.width * xRatio, y: box.height * yRatio } });
}

async function expectLocked(page, btn) {
  await expect(lockSwitch(page)).toHaveAttribute('aria-checked', 'true');
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(btn).toHaveClass(/locked/);
}

// Each tool clicks its own two spots, so no click lands on an earlier element.
const TOOLS = [
  { name: 'Text', spots: [[0.2, 0.2], [0.5, 0.5]] },
  { name: 'Date', spots: [[0.2, 0.32], [0.5, 0.62]] },
  { name: 'Mark', spots: [[0.2, 0.44], [0.5, 0.74]] },
];

test.describe('Sign toolbar double-click locks every tool (SIGN-30)', () => {
  test('double-clicking Text, Date or Mark locks it across two real placements', async ({ page }) => {
    await openSignTool(page);
    const elements = page.locator('[data-editor-element]');

    for (const { name, spots: [first, second] } of TOOLS) {
      await test.step(name, async () => {
        const btn = toolButton(page, name);
        const before = await elements.count();

        await btn.dblclick();
        await expectLocked(page, btn);

        await clickOverlayAt(page, ...first);
        // A locked tool must still show locked immediately after one placement.
        await expectLocked(page, btn);

        await clickOverlayAt(page, ...second);
        await expectLocked(page, btn);
        await expect(elements, `two ${name} placements`).toHaveCount(before + 2);

        // Stop the tool with its own button, as a person would, before the next one.
        await btn.click();
        await expect(lockSwitch(page), `${name} stopped`).toHaveCount(0);
        await expect(btn, `${name} stopped`).toHaveAttribute('aria-pressed', 'false');
      });
    }
  });
});
