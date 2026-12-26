/**
 * Whether a page is being opened by our own tooling, not a person: a build at its own `vercel.app`
 * address, or a browser driven by automation. An allowlist of `pdkef.com` would drop the people who
 * read the site through Google Translate, which serves it from its own address.
 * Asked of the page it runs in unless told otherwise.
 */
export function isTestTraffic(
  page: { hostname: string | undefined; webdriver: boolean | undefined } = { hostname: location.hostname, webdriver: navigator.webdriver },
): boolean {
  return page.webdriver === true || (page.hostname ?? '').endsWith('.vercel.app');
}
