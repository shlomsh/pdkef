import { test, expect } from '@playwright/test';
import { openTool } from '../../../../e2e/support/tool.js';
import { enterFullscreen } from './fullscreen.js';

/* PDK-273: a right-to-left scroller counts its scrollLeft down from 0, so a board wider than the screen opened on its right
   edge and a zoom had nothing to centre with. Real scroll geometry, which jsdom does not have. */

test.use({ serviceWorkers: 'block', viewport: { width: 1000, height: 700 } });

const WORDS = {
  '/highlight-pdf/': { zoom: 'Zoom', fit: 'Fit text', tryIt: 'Try it on this paper' },
  '/he/highlight-pdf/': { zoom: 'גודל תצוגה', fit: 'התאמה לטקסט', tryIt: 'נסו על המאמר הזה' },
};

async function fitTextInFullscreen(page, route) {
  await openTool(page, route);
  // The practice paper: its margins are narrower than the space Fit text leaves, so the board ends up wider than the screen.
  await page.locator('#app').getByRole('button', { name: WORDS[route].tryIt }).click();
  await page.locator('[data-page-overlay]').first().waitFor();
  await enterFullscreen(page);
  await page.getByRole('button', { name: new RegExp(WORDS[route].zoom) }).first().click();
  await page.getByText(WORDS[route].fit, { exact: true }).first().click();
  const workspace = page.locator('[data-workspace]');
  await expect.poll(() => workspace.evaluate((ws) => ws.scrollWidth - ws.clientWidth)).toBeGreaterThan(20);
  await expect.poll(() => workspace.evaluate((ws) => ws.scrollLeft)).toBeGreaterThan(5);
  const box = await page.locator('[data-page-overlay]').first().boundingBox();
  return { left: Math.round(box.x), right: Math.round(box.x + box.width) };
}

test('Fit text in full screen shows the same part of the page right to left as left to right', async ({ page, browser }) => {
  const hebrew = await fitTextInFullscreen(page, '/he/highlight-pdf/');
  const direction = await page.locator('[data-page-header]').first().evaluate((el) => getComputedStyle(el).direction);
  expect(direction).toBe('rtl');
  // A context of its own: in the first one the tool would reopen the paper it already has.
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1000, height: 700 } });
  expect(hebrew).toEqual(await fitTextInFullscreen(await context.newPage(), '/highlight-pdf/'));
  await context.close();
});
