/**
 * Where this visit began: the site that led here and the first PDkef page opened. Kept in the tab's own storage, because
 * moving on to a second page replaces the referrer with our own address. It stays on the device as read; what is sent of
 * it is worked out in visitSource.ts. Small on purpose: it loads on every page.
 */
const KEY = 'pdkef:visit-start';

/**
 * Notes the start when this page was not opened from another PDkef page, nor by Google's sign-in sending the person back to
 * /drive/. BaseLayout calls it as the page is read, before anyone can move on. Safe to call again on the same page; never throws.
 */
export function noteVisitStart(referrer = document.referrer): void {
  try {
    if (referrer.startsWith(`${location.origin}/`) || referrer.startsWith('https://accounts.google.')) return;
    sessionStorage.setItem(KEY, JSON.stringify([referrer, location.pathname]));
  } catch {
    // expected: blocked storage only means the start is forgotten on the next page
  }
}

/** The referrer and page noted in this tab, or null when it began in another tab or nothing could be kept. */
export function visitStart(): [referrer: string, page: string] | null {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    return Array.isArray(kept) && typeof kept[0] === 'string' && typeof kept[1] === 'string' ? [kept[0], kept[1]] : null;
  } catch {
    // expected: blocked storage or a damaged value is the same as none
    return null;
  }
}
