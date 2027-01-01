/**
 * The A/B test of Redact's first screen (English /redact/ only): `letter`, the screen as it was, against `device`, which
 * says and draws that the file stays on the device (components/tool-page/DeviceFirstScreen.astro). Both are in the page's
 * HTML; `data-first-screen` on <html>, set here before the first paint, says which one shows. Without it, `letter` does.
 *
 * Each browser draws once, by a toss of its own that no other test shares, and keeps the answer. One that keeps nothing
 * would meet both, so it stays with `letter` and is not counted, as is a browser driven by automation.
 *
 * `/redact/?first-screen=device` (or `letter`) shows that one to whoever wants to look: nothing is kept, and the page sends
 * no usage events (it counts as test traffic).
 */
/** @testSeam */
export const FIRST_SCREENS = ['letter', 'device'] as const;

/** Whether people are being split. Until then only the address above shows `device`. */
const RUNNING = false;

/** Ships as an inline script, so nothing it uses may live outside it. @testSeam */
export function pickFirstScreen(win: Window, screens: readonly string[], running: boolean): void {
  const show = (screen: string) => win.document.documentElement.setAttribute('data-first-screen', screen);
  const key = 'pdkef:redact-first-screen';
  try {
    const asked = new URLSearchParams(win.location.search).get('first-screen');
    if (asked) {
      // What isTestTraffic (testTraffic.ts) asks; the script it is in has no room for an address of ours.
      Object.defineProperty(win.navigator, 'webdriver', { value: true });
      if (screens.includes(asked)) show(asked);
      return;
    }
    if (!running || win.navigator.webdriver) return;
    let screen = win.localStorage.getItem(key);
    if (!screen || !screens.includes(screen)) {
      screen = screens[win.crypto.getRandomValues(new Uint8Array(1))[0]! % screens.length]!;
      win.localStorage.setItem(key, screen);
    }
    show(screen);
  } catch {
    // expected: blocked or full storage keeps no answer, so this browser is not in the test
  }
}

export const firstScreenScript = `(${pickFirstScreen.toString()})(window, ${JSON.stringify(FIRST_SCREENS)}, ${RUNNING});`;
