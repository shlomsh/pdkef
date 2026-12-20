/**
 * The canvas a page is drawn on, inside its wrapper. PDK-165: the page's paper (PagePaper.tsx) holds a soft copy first and
 * the page's canvas after it; whoever reads the page (the whiteout colour, the Delete lift) reads the page, never the copy.
 */
export function pageCanvas(wrapper: Element | null | undefined): HTMLCanvasElement | null {
  return wrapper?.querySelector<HTMLCanvasElement>('[data-page-copy] ~ canvas') ?? null;
}
