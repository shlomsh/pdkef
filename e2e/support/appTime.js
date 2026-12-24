// Waiting in the page's own time instead of the test's (PDK-237).
//
// "Nothing may happen for a while" is a question about the page's timers. A sleep in the test answers it only on a
// fast machine: on a slow one the page has not got that far, and the check passes without having looked.

/**
 * Puts the page's timers under the test's control. Time still passes by itself. Call before `goto`, and before
 * adding a script that samples frames.
 * On such a page `performance.getEntriesByType` lists nothing, so use a buffered `PerformanceObserver`; and
 * `requestAnimationFrame` is a timer of the owned clock, so a sampler uses `window.__realFrame`.
 * @param {import('@playwright/test').Page} page
 */
export async function ownAppTime(page) {
  // Saved before the clock replaces it. On the context, like the clock: a page's own scripts run after those, so
  // on a second page they would find the replacement.
  await page.context().addInitScript(() => {
    const frame = window.requestAnimationFrame;
    window.__realFrame ??= (callback) => {
      if (!/\[native code\]/.test(Function.prototype.toString.call(frame))) throw new Error('__realFrame is the clock\'s, not the browser\'s');
      return frame.call(window, callback);
    };
  });
  await page.clock.install();
}

/**
 * Lets `ms` of the page's time pass quickly: every timer due in it has fired when this resolves, and the page
 * has drawn what they changed. It passes in steps with a real frame after each, so a read or a render that one
 * timer starts can set the next. Work slower than that (a file being read) needs its own signal first.
 * Needs `ownAppTime`.
 * @param {import('@playwright/test').Page} page
 * @param {number} ms
 */
export async function passAppTime(page, ms) {
  const step = Math.max(100, Math.ceil(ms / 15));
  for (let left = ms; left > 0; left -= step) {
    await page.clock.runFor(Math.min(step, left));
    await page.evaluate(() => new Promise((done) => { window.__realFrame(done); }));
  }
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
    const frame = window.__realFrame ?? requestAnimationFrame;
    await new Promise((done) => { frame(() => frame(done)); });
  });
}
