/**
 * Offline, a tool page that was never opened online has no cached copy, so the service worker
 * answers with the cached home page under the tool's URL. Nothing said so; the person saw a page
 * that ignored them. This detects that case (a page whose canonical URL is another path, while
 * offline) and unhides the notice in `AppUpdateLine.astro`'s markup. Pure decision, tiny wiring.
 */
interface Inputs {
  online: boolean;
  pathname: string;
  canonical: string | null;
}

const withSlash = (path: string) => (path.endsWith('/') ? path : `${path}/`);

/** @testSeam */
export function isOfflineFallback({ online, pathname, canonical }: Inputs): boolean {
  if (online || !canonical) return false;
  try {
    return withSlash(new URL(canonical).pathname) !== withSlash(pathname);
  } catch {
    // expected: a malformed canonical means we cannot tell, so say nothing
    return false;
  }
}

/** @testSeam */
export function showOfflineNotice(doc: Document): void {
  doc.querySelector('[data-offline-notice]')?.removeAttribute('hidden');
}

export function startOfflineNotice(doc: Document = document, win: Window = window): void {
  const check = () => {
    const canonical = doc.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? null;
    if (isOfflineFallback({ online: win.navigator.onLine, pathname: win.location.pathname, canonical })) showOfflineNotice(doc);
  };
  check();
  doc.querySelector('[data-offline-notice-dismiss]')?.addEventListener('click', () => {
    doc.querySelector('[data-offline-notice]')?.setAttribute('hidden', '');
  });
}
