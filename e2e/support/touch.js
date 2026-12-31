// One touch-tap helper for the e2e specs. Raw `page.touchscreen.tap` is held at zero by scripts/check-raw-tap-ratchet.mjs.
import { expect } from '@playwright/test';

// Why: on Linux CI a tap can be counted as the second click of a double click and open nothing, so a tap that waits for a result is repeated until `done()` holds.
export async function tapUntil(page, { x, y }, done, { intervals = [600], timeout } = {}) {
  await page.touchscreen.tap(x, y);
  let first = true;
  await expect.poll(async () => {
    if (await done()) return true;
    // The first check follows the tap just made; only later checks tap again.
    if (!first) await page.touchscreen.tap(x, y);
    first = false;
    return false;
  }, { intervals, timeout }).toBe(true);
}

// Why: a tap where a repeat would undo the first (toggles, arming, deliberate double taps) must stay a single tap, and this keeps it a named choice.
export async function tapOnce(page, { x, y }) {
  await page.touchscreen.tap(x, y);
}

// Why: a double tap has to land inside the app's 400ms window. Two awaited taps leave the gap to the machine's speed
// (measured 504ms on a slowed browser), so both are sent together.
export async function tapTwice(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error('tapTwice: the target has no bounding box');
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await Promise.all([tapOnce(page, point), tapOnce(page, point)]);
}

// Why: GRID-11's long press. Chromium gets a real touch through CDP (Playwright's touchscreen only taps); WebKit has no CDP, so its
// press is a synthetic touch PointerEvent on the element. The finger stays down until `shown` is visible, then lifts.
export async function holdUntil(page, locator, shown) {
  // A page grid stays hidden until its fit settles; a press on it before then lands on whatever is beneath.
  await expect(locator).toBeVisible();
  // Sticky bars cover the top of a phone screen: centre the target first, as a thumb would by scrolling.
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  // Press only once the target holds still: a dialog that just closed can scroll the page again as it returns focus.
  let box = await locator.boundingBox();
  await expect.poll(async () => {
    const next = await locator.boundingBox();
    const still = Boolean(box && next && next.x === box.x && next.y === box.y);
    box = next;
    return still;
  }).toBe(true);
  if (!box) throw new Error('holdUntil: the target has no bounding box');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (page.context().browser()?.browserType().name() === 'chromium') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await expect(shown).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    return;
  }
  // After a scroll WebKit repeats a mouse move at the last tapped spot; on the target it reads as the finger moving and ends the hold.
  await page.mouse.move(0, 0);
  const init = { pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, bubbles: true };
  await locator.dispatchEvent('pointerdown', init);
  await expect(shown).toBeVisible();
  await locator.dispatchEvent('pointerup', init);
}
