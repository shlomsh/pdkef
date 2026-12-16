import { ZOOM_MIN, clampZoom, fitScale, resolveZoom, type PageBox, type Viewport, type ZoomSetting } from './fit.ts';
import { ACTUAL_SIZE } from './percent.ts';
import type { KeyAction } from '../marker/keys.ts';

/** The page a fit sizes by: the widest, since the column is as wide as the widest page; of pages that wide, the tallest, so a whole-page fit shows each one whole. */
export function widestPage(pages: readonly PageBox[]): PageBox | undefined {
  return pages.reduce<PageBox | undefined>((w, p) => (!w || p.width > w.width || (p.width === w.width && p.height > w.height) ? p : w), undefined);
}

/** READ-23: every page shown as wide as the document's widest, in its own shape, so a portrait page beside a landscape spread fills the same width and the notes keep one column. */
export function evenPageWidths(pages: readonly PageBox[]): PageBox[] {
  const width = pages.reduce((w, p) => Math.max(w, p.width), 0);
  return pages.map((p) => {
    const k = width / p.width;
    return k === 1 ? p : { width, height: p.height * k, textLeft: p.textLeft * k, textRight: p.textRight * k };
  });
}

/** The full-screen lowest zoom: the whole-page fit (the widest page with its notes column), whatever ZOOM_MIN says. */
export function fullscreenFloor(page: PageBox | undefined, view: Viewport, noted: boolean): number {
  return page && view.width > 0 ? fitScale('page', page, view, { noted, notesIn: 'px' }) : ZOOM_MIN;
}

/**
 * The zoom the view shows: Fit width of the card in the normal view, the remembered setting in full screen.
 * With notes, Fit width and Fit text leave room for the notes column (R28): NOTES_W px beside the page in
 * both views, so full screen's Fit width has the normal view's proportions. A numeric zoom is unchanged.
 */
export function displayZoom(setting: ZoomSetting, inFullscreen: boolean, page: PageBox | undefined, view: Viewport, noted: boolean): number {
  if (!page || view.width === 0) return typeof setting === 'number' && inFullscreen ? clampZoom(setting) : ACTUAL_SIZE;
  // Only full screen floors a numeric zoom at the page fit; the normal view is always Fit width.
  // The normal view's workspace already sits inside the card gutters; only full screen, edge to edge, adds its own.
  return inFullscreen ? resolveZoom(setting, page, view, { noted, notesIn: 'px' }, fullscreenFloor(page, view, noted)) : fitScale('width', page, view, { noted, notesIn: 'px', pad: 0 });
}

/**
 * How much the header, rail and comments scale: 1 in the normal view, and in full screen the zoom over full screen's
 * own Fit width (with or without the notes column), so full screen opens with the normal view's proportions and
 * a zoom scales everything from there. 1 when there is no base to measure against.
 */
export function chromeScale(zoom: number, inFullscreen: boolean, page: PageBox | undefined, view: Viewport, noted: boolean): number {
  if (!inFullscreen || !page || view.width === 0) return 1;
  const base = fitScale('width', page, view, { noted, notesIn: 'px' });
  return base > 0 ? zoom / base : 1;
}

/** A ctrl+wheel pinch or a zoom key: the full-screen zoom inputs; the normal view leaves them to the browser. */
export function isZoomInput(input: { type: 'wheel'; ctrlKey: boolean } | { type: 'key'; action: KeyAction | null }): boolean {
  if (input.type === 'wheel') return input.ctrlKey;
  return input.action?.type === 'zoom' || input.action?.type === 'zoomActual';
}
