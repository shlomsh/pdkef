/**
 * The canvas a page is drawn on, inside its wrapper. PDK-165: a page let go shows a soft copy, laid before its canvas until
 * the page is drawn again; whoever reads the page (the whiteout colour, the Delete lift) reads the page, never the copy.
 */
export function pageCanvas(wrapper: Element | null | undefined): HTMLCanvasElement | null {
  if (!wrapper) return null;
  return wrapper.querySelector('[data-page-copy]')
    ? wrapper.querySelector<HTMLCanvasElement>('[data-page-copy] ~ canvas')
    : wrapper.querySelector('canvas');
}
