// PDK-220: a phone held sideways. The page runs to the glass on both sides (viewport-fit=cover), so the camera
// covers whatever sits in the side safe area. Only a real engine lays out env(safe-area-inset-*), and only a
// touch screen keeps :hover after a tap.
import { test, expect } from '@playwright/test';
import { waitForIsland } from './support/tool.js';
import { tapOnce } from './support/touch.js';

test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

const INSET = 59;

/** Everything on the page to read or press that reaches into the inset, wherever it is down the page, and how much was looked at. */
const crossing = (page, side) => page.evaluate(({ side, inset }) => {
  const from = side === 'left' ? inset : 0;
  const to = side === 'right' ? innerWidth - inset : innerWidth;
  // A scroller, and a screen reader's one-pixel box, show only what is inside their own padding box.
  const shownBetween = (box) => {
    let [start, end] = [0, innerWidth];
    for (let p = box; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowX === 'visible') continue;
      const left = p.getBoundingClientRect().left + p.clientLeft;
      [start, end] = [Math.max(start, left), Math.min(end, left + p.clientWidth)];
    }
    return [start, end];
  };
  const found = [];
  let looked = 0;
  const look = (el, rects, box) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    const [start, end] = shownBetween(box);
    for (const rect of rects) {
      const [left, right] = [Math.max(rect.left, start), Math.min(rect.right, end)];
      if (right - left <= 1 || rect.height < 1) continue;
      looked += 1;
      if (left < from - 0.5 || right > to + 0.5) {
        found.push(`${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 40)}" ${Math.round(left)}..${Math.round(right)}`);
      }
    }
  };
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (node) => (
    node.data.trim() && !node.parentElement.closest('script, style, noscript') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT));
  while (texts.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(texts.currentNode);
    look(texts.currentNode.parentElement, range.getClientRects(), texts.currentNode.parentElement);
  }
  // A sticker card hangs a little crooked, so its corner leans out of the column; its words are looked at above.
  for (const el of document.querySelectorAll('a:not(.sticker), button, input:not([type=file]), canvas')) look(el, el.getClientRects(), el.parentElement);
  return { looked, found };
}, { side, inset: INSET });

/** Where each bar's own background starts and ends, in px from the glass on either side. */
const gapsToGlass = (page, bars) => page.evaluate((bars) => bars.map((bar) => {
  const el = document.querySelector(bar);
  const { left, right } = el.getBoundingClientRect();
  const { backgroundColor, backgroundImage } = getComputedStyle(el);
  const painted = backgroundImage !== 'none' || backgroundColor !== 'rgba(0, 0, 0, 0)';
  return { bar, painted, left, right: innerWidth - right };
}), bars);

const atTheGlass = (bars) => bars.map((bar) => ({ bar, painted: true, left: 0, right: 0 }));

for (const side of ['left', 'right']) {
  test(`with the camera on the ${side}, home and Redact keep what is read or pressed clear of it and their bars reach the glass`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { [side]: INSET, [`${side}Max`]: INSET } });

    await page.goto('/');
    await waitForIsland(page);
    const home = await crossing(page, side);
    const homeBars = ['[data-home-bar]', '.home-hero', '#home-dock', '.o-art', 'footer'];
    expect.soft(home.looked).toBeGreaterThan(100);
    expect.soft(home.found, '/').toEqual([]);
    expect.soft(await gapsToGlass(page, homeBars)).toEqual(atTheGlass(homeBars));

    await page.getByRole('button', { name: /practice letter/ }).click();
    await page.waitForURL('**/redact/');
    await page.locator('[data-workspace] canvas').first().waitFor();
    const redact = await crossing(page, side);
    const redactBars = ['body > .sticky', '.tool-stage', 'footer'];
    expect.soft(redact.looked).toBeGreaterThan(100);
    expect.soft(redact.found, '/redact/').toEqual([]);
    expect.soft(await gapsToGlass(page, redactBars)).toEqual(atTheGlass(redactBars));
  });
}

test('a tap leaves no hover look on the picker, a saved file or a practice document', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    localStorage.setItem('pdf-toolkit:workspace:recent-files', JSON.stringify([{ id: 'sha256:saved', tool: 'merge', fileName: 'saved', savedAt: Date.now() }]));
    // The look is the subject: the press itself opens nothing.
    addEventListener('click', (event) => { event.preventDefault(); event.stopImmediatePropagation(); }, true);
  });
  await page.goto('/');
  await waitForIsland(page);
  const look = (tile) => tile.evaluate((el) => [el, ...el.querySelectorAll('*')].map((part) => {
    const { backgroundColor, backgroundImage, borderColor, transform } = getComputedStyle(part);
    return { backgroundColor, backgroundImage, borderColor, transform };
  }));
  for (const tile of [
    page.getByRole('button', { name: /Choose files/ }).first(),
    page.locator('#home-files li').getByRole('button', { name: /saved/ }).first(),
    page.getByRole('button', { name: /practice form/ }),
  ]) {
    await tile.scrollIntoViewIfNeeded();
    const rest = await look(tile);
    const { x, y, width, height } = await tile.boundingBox();
    await tapOnce(page, { x: x + width / 2, y: y + height / 2 });
    expect.soft(await tile.evaluate((el) => el.matches(':hover'))).toBe(true);
    expect.soft(await look(tile)).toEqual(rest);
  }
});
