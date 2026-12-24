// Waiting in the page's own time instead of the test's (PDK-237).
//
// "Nothing may happen for a while" is a question about the page's timers. A sleep in the test answers it only on a
// fast machine: on a slow one the page has not got that far, and the check passes without having looked.

/**
 * Puts the page's timers under the test's control. Time still passes by itself. Call before `goto`.
 * On such a page `performance.getEntriesByType` lists nothing; use a buffered `PerformanceObserver`.
 * @param {import('@playwright/test').Page} page
 */
export async function ownAppTime(page) {
  await page.clock.install();
}

/**
 * Lets `ms` of the page's time pass at once: every timer due in it has fired when this resolves, and the
 * page has drawn what they changed. Needs `ownAppTime`.
 * @param {import('@playwright/test').Page} page
 * @param {number} ms
 */
export async function passAppTime(page, ms) {
  await page.clock.runFor(ms);
  await drawn(page);
}

/**
 * Resolves once nothing is left to move: fonts loaded, every finite animation finished, two frames drawn.
 * @param {import('@playwright/test').Page} page
 */
export async function drawn(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const finite = document.getAnimations().filter((animation) => (
      animation.playState === 'running' && animation.timeline === document.timeline
      && Number.isFinite(animation.effect?.getComputedTiming().endTime)
    ));
    await Promise.all(finite.map((animation) => animation.finished.catch(() => {})));
    await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
  });
}
