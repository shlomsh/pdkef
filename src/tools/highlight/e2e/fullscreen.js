import { expect } from '@playwright/test';

/** Presses the Full screen button in the file line and waits for the Reading lamp to be up. `tapUntil` is no answer
 * here: the button is a toggle, so a retry could undo the first press. The page then crossfades into its place in the
 * lamp for a second, so a box measured before the board's animation ends names a spot it has left (QUAL-59). */
export async function enterFullscreen(page, press = 'click') {
  const toggle = page.locator('[data-fullscreen-toggle]').first();
  await toggle.waitFor({ state: 'attached' });
  await toggle.waitFor({ state: 'visible' });
  await toggle[press]();
  await expect(page.locator('[data-fullscreen]')).toBeAttached();
  await page.locator('[data-fullscreen-part="board"]').evaluate((board) => Promise.allSettled(board.getAnimations().map((a) => a.finished)));
}
