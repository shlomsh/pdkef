// The rating ask opens a modal about 1.5s after a finished download, so on a slow runner it lands on the steps that
// follow and holds their clicks (PDK-165). Every spec therefore starts as a device that was asked a moment ago
// (playwright.config.js). A spec whose subject is the ask removes the key.
const ASKED_AT_KEY = 'pdkef:rating-asked-at';

export const ratingAlreadyAsked = (origin) => ({
  cookies: [],
  origins: [{ origin, localStorage: [{ name: ASKED_AT_KEY, value: String(Date.now()) }] }],
});

/** For a spec that needs empty storage: clearing it would bring the ask back. */
export async function clearStorageKeepingRatingQuiet(page) {
  await page.addInitScript((key) => {
    try {
      localStorage.clear();
      localStorage.setItem(key, String(Date.now()));
    } catch { /* private mode */ }
  }, ASKED_AT_KEY);
}

export async function makeRatingAskDue(page) {
  await page.addInitScript((key) => localStorage.removeItem(key), ASKED_AT_KEY);
}
