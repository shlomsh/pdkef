/**
 * PDK-239: the page a person is on says which tools have a page in its language (`data-handoff-hrefs`,
 * written at build time by ToolStage.astro, keyed by English route). Anything it does not list, and
 * every English page, goes where `href` already points.
 */
export function hrefInPageLanguage(href: string): string {
  const table = globalThis.document?.querySelector('[data-handoff-hrefs]')?.getAttribute('data-handoff-hrefs');
  if (!table) return href;
  const [path, query] = href.split('?');
  const localized = (JSON.parse(table) as Record<string, string>)[path];
  if (!localized) return href;
  return query ? `${localized}?${query}` : localized;
}

/** `hrefInPageLanguage` for a plain link: offline it goes to the English page, the one every device has, since language pages are not precached. */
export const linkInPageLanguage = (href: string, offline = globalThis.navigator?.onLine === false): string =>
  offline ? href : hrefInPageLanguage(href);
