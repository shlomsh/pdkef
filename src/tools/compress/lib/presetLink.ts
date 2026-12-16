/**
 * SEO-68: a link that opens Compress already set to an exact size, for a page whose form says
 * "upload a PDF under 200 KB". `?kb=200` on /compress/, /compress-image/ or a localized edition
 * starts the island on Exact size at 200 KB. The canonical stays the bare path (BaseLayout.astro
 * builds it from the pathname) and the service worker serves the query from the cached page.
 */

/** The image picker's own minimum; the PDF picker's is 10, but a lower size only lands on the closest achievable result. */
export const MIN_PRESET_KB = 5;
/** About 100 MB: past any upload limit a form states, and well short of a number that is a typo. */
export const MAX_PRESET_KB = 100_000;

/** The size in `?kb=`, as plain digits within the bounds, or null; anything else is ignored quietly. */
export function readPresetKB(search: string): number | null {
  const raw = new URLSearchParams(search).get('kb');
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const kb = Number(raw);
  return kb >= MIN_PRESET_KB && kb <= MAX_PRESET_KB ? kb : null;
}

/** The address of this page set to `kb`, and nothing else from the current query. */
export function presetLinkFor(origin: string, pathname: string, kb: number): string {
  return `${origin}${pathname}?kb=${kb}`;
}
