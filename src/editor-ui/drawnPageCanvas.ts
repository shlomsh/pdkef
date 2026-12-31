/**
 * The page's own canvas under `root`, or null while the page is not drawn. A page that is let go shows a small blurry copy
 * (`[data-page-copy]`, PagePaper.tsx) until it is drawn again: read then, the copy, or the half-drawn canvas under it, would
 * put marks in the wrong place.
 */
export function drawnPageCanvas(root: ParentNode | null | undefined): HTMLCanvasElement | null {
  const canvases = Array.from(root?.querySelectorAll<HTMLCanvasElement>('canvas') ?? []);
  if (canvases.some((canvas) => canvas.closest('[data-page-copy]'))) return null;
  return canvases.find((canvas) => canvas.width > 0 && canvas.height > 0) ?? null;
}
