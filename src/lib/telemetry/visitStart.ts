/**
 * Where this visit began: the site that led here and the first PDkef page opened. Kept in the tab's own storage, because
 * moving on to a second page replaces the referrer with our own address. It stays on the device as read; what is sent of
 * it is worked out in visitSource.ts. Small on purpose: it loads on every page.
 */
export const VISIT_START_KEY = 'pdkef:visit-start';
export type VisitStart = [referrer: string, page: string];

/** The page by the name it gives itself, so a mistyped address is only ever `/404/`. */
const thisPage = (): string => new URL(document.querySelector<HTMLLinkElement>('link[rel=canonical]')?.href ?? location.href).pathname;

/**
 * Notes the start when this page was not opened from another PDkef page, nor by Google's sign-in sending the person back to
 * /drive/. BaseLayout calls it as the page is read, before anyone can move on. Safe to call again on the same page; never throws.
 * Gives the start when this page is it, kept or not.
 */
export function noteVisitStart(referrer = document.referrer): VisitStart | null {
  if (referrer.startsWith(`${location.origin}/`) || referrer.startsWith('https://accounts.google.')) return null;
  const start: VisitStart = [referrer, thisPage()];
  try {
    sessionStorage.setItem(VISIT_START_KEY, JSON.stringify(start));
  } catch {
    // expected: blocked storage only means the start is forgotten on the next page
  }
  return start;
}
