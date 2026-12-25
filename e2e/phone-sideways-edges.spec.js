// PDK-220: a phone held sideways. The page runs to the glass on both sides (viewport-fit=cover), so the camera
// covers whatever sits in the side safe area. Only a real engine lays out env(safe-area-inset-*), and only a
// touch screen keeps :hover after a tap.
import { test, expect } from '@playwright/test';
import { waitForIsland } from './support/tool.js';
import { tapOnce } from './support/touch.js';

const WIDTH = 844;
const INSET = 59;

test.use({ viewport: { width: WIDTH, height: 390 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });

/** How far a box stays from the glass on its nearer side. */
const fromTheGlass = async (locator) => {
  const { x, width } = await locator.boundingBox();
  return Math.round(Math.min(x, WIDTH - x - width));
};

// Boxes whose place is the layout's alone, never the text's: a wider system font moves none of them.
test('home and Redact stay clear of the camera at both sides, and their bars reach the glass', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: INSET, leftMax: INSET, right: INSET, rightMax: INSET } });
  const check = async (clear, bars) => {
    for (const [name, box] of Object.entries(clear)) expect.soft(await fromTheGlass(box), name).toBeGreaterThanOrEqual(INSET);
    for (const bar of bars) expect.soft(await fromTheGlass(page.locator(bar)), bar).toBe(0);
  };

  await page.goto('/');
  await waitForIsland(page);
  const letter = page.getByRole('button', { name: /practice letter/ });
  await check({
    logo: page.locator('[data-home-bar] a').first(),
    'last pill': page.locator('[data-home-bar] a').last(),
    headline: page.locator('h1'),
    'Choose files': page.getByRole('button', { name: /Choose files/ }).first(),
    'practice document': letter,
    'first tool': page.locator('#home-dock a').first(),
  }, ['[data-home-bar]', '#home-dock', 'footer']);

  await letter.click();
  await page.waitForURL('**/redact/');
  await page.locator('[data-workspace] canvas').first().waitFor();
  await check({ logo: page.locator('body > .sticky a').first(), title: page.locator('[data-hero-row]'), card: page.locator('[data-tool-card]') }, ['body > .sticky', '.tool-stage', 'footer']);
});

test('a tap leaves no hover look on a picker, a saved file or a practice document', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pdf-toolkit:workspace:recent-files', JSON.stringify([{ id: 'sha256:saved', tool: 'merge', fileName: 'saved', savedAt: Date.now() }]));
    // The look is the subject: the press itself opens nothing.
    addEventListener('click', (event) => { event.preventDefault(); event.stopImmediatePropagation(); }, true);
  });
  const look = (tile) => tile.evaluate(async (el) => {
    await Promise.all(el.getAnimations({ subtree: true }).map((move) => move.finished));
    return [el, ...el.querySelectorAll('*')].map((part) => {
      const { backgroundColor, backgroundImage, borderColor, transform } = getComputedStyle(part);
      return { backgroundColor, backgroundImage, borderColor, transform };
    });
  });
  const saved = page.locator('#home-files li').getByRole('button', { name: /saved/ });
  for (const [path, tiles] of [
    ['/', [page.getByRole('button', { name: /Choose files/ }), saved, page.getByRole('button', { name: /practice form/ })]],
    ['/redact/', [page.locator('label:has([data-file-input])')]],
  ]) {
    await page.goto(path);
    // Every island, not the first: Chromium drops the hover a tap left when the page hydrates after it.
    await waitForIsland(page);
    await expect(page.locator('astro-island[client="load"][ssr]')).toHaveCount(0);
    for (const tile of tiles) await expect(tile.first()).toBeVisible();
    for (const tile of tiles.map((all) => all.first())) {
      await tile.scrollIntoViewIfNeeded();
      // Its picture first: one that arrives after the tap makes Chromium drop the hover.
      await expect.poll(() => tile.evaluate((el) => [...el.querySelectorAll('img')].every((img) => img.complete))).toBe(true);
      const rest = await look(tile);
      const { x, y, width, height } = await tile.boundingBox();
      await tapOnce(page, { x: x + width / 2, y: y + height / 2 });
      await expect(page.locator(':active')).toHaveCount(0); // the pressed look is allowed, and ends by itself
      const tap = await tile.evaluate((el, at) => ({
        hover: el.matches(':hover'),
        report: `${el.outerHTML.slice(0, 80)} tapped at ${at.x},${at.y}, under it now ${document.elementFromPoint(at.x, at.y)?.outerHTML.slice(0, 80)}`,
      }), { x: x + width / 2, y: y + height / 2 });
      expect.soft(tap.hover, tap.report).toBe(true);
      expect.soft(await look(tile)).toEqual(rest);
    }
  }
});
