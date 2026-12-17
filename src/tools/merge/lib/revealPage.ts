/**
 * How far to scroll so a file's first page shows (Shlomi, 2026-12-17): a tap
 * on its chip brings the page up just under the pinned name line and chips,
 * its file caption above it. A page already in full view stays put. Pure:
 * the caller measures and scrolls.
 */
interface RevealView {
  /** Where the pinned rows end, from the top of the screen. */
  pinnedBottom: number;
  viewportHeight: number;
  /** Room kept above the page for its file caption. */
  caption: number;
}

export function revealScroll(page: { top: number; bottom: number }, { pinnedBottom, viewportHeight, caption }: RevealView): number {
  const visible = page.top >= pinnedBottom + caption && page.bottom <= viewportHeight;
  return visible ? 0 : page.top - pinnedBottom - caption;
}
