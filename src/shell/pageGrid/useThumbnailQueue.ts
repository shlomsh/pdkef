import type { AnalyticsTool } from '#lib/telemetry/usageEventSchema.ts';
import { useCallback, useEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';
import type { PlanEntry } from '#lib/pages/pagePlan.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { thumbnailFailure, ThumbnailDrawStalled } from './thumbnailFailure.ts';
import type { GroupedWork } from '#lib/hooks/useGroupedWork.ts';
import { watchStep } from '#lib/telemetry/watchdog.ts';
import { toolJobName } from '../toolJobName.ts';
import { CELL_RATIO, MIN_CELL } from './useStageFit.ts';
import type { useThumbnailSources, GridSource } from './useThumbnailSources.ts';
import type { usePageAspects } from './usePageAspects.ts';
import { rasterWidthForItem } from './stageFit.ts';
import { spansTwo } from './cellGeometry.ts';

/* MERGE-08's budget: 150 px PNG on desktop (15 to 25 KB a page), 96 px JPEG
   at 0.7 under 768 px (2 to 3 KB), so a 400-page set stays under 10 MB of
   data URLs on desktop and around 1 MB on a phone. Only pages near the
   viewport render (an IntersectionObserver over the document's own scroll,
   since the grid no longer scrolls itself - root: null), one at a time,
   yielding between pages. */
/* How far past the viewport a page is rendered ahead: the observer's root
   margin and the visible scan's reach, so the two can never disagree. */
const NEAR_VIEWPORT_PX = 400;

export function isPhoneViewport(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(max-width: 767px)').matches;
}

/* Phone: 96 px JPEG. Tablet: the fixed 150 px PNG. Desktop (MERGE-24): the
   raster follows the fitted cell width, in steps (stageFit.rasterWidthFor).
   The memory note: a bigger raster only happens when few pages are on
   screen, because the cell only grows when there are few - a 400-page set
   stays at the 104px floor, where the raster stays at the 150 px budget above
   whatever the screen density (rasterWidthFor). */
function thumbnailOptions(desktopCell: number | null, span: 1 | 2 = 1) {
  if (isPhoneViewport()) return { width: 96, type: 'image/jpeg', quality: 0.7 };
  if (desktopCell == null) return { width: 150, type: 'image/png' };
  return { width: rasterWidthForItem(desktopCell, span, 12, window.devicePixelRatio || 1), type: 'image/png' };
}

/* Shlomi's follow-up (2026-09-13), item 1: one continuous CSS grid now
   (`grid-template-columns: repeat(auto-fill, <cell>px)`), so every
   thumbnail - across every file - lines up to the same column grid. Desktop
   keeps its 104px portrait cell (3:4 box, unchanged since wave 2); the phone
   cell shrinks from 96px to 72px (same 3:4 box: 72 x 96) so four columns fit
   the 319px card content width with 8px gaps (4*72 + 3*8 = 312). The
   thumbnail itself still rasterises at 96px on a phone (thumbnailOptions
   above) and simply downscales into the smaller box. MERGE-24: on a desktop
   viewport the cell instead takes the width useStageFit fits to the stage
   (same 104:138 box, scaled); tablet keeps 104 x 138. */
export function baseCellSize(desktopCell: number | null): { w: number; h: number } {
  if (isPhoneViewport()) return { w: 72, h: 96 };
  if (desktopCell == null) return { w: MIN_CELL, h: 138 };
  return { w: desktopCell, h: Math.round(desktopCell / CELL_RATIO) };
}

type Sources = ReturnType<typeof useThumbnailSources>;
type Aspects = ReturnType<typeof usePageAspects>;

interface ThumbnailQueueOptions {
  entries: GridSource[];
  planRef: { readonly current: PlanEntry[] };
  gridSources: Pick<Sources, 'sources' | 'sourceFor'> & Pick<Aspects, 'forget'>;
  aspects: Aspects['aspects'];
  desktopCell: number | null;
  fitPending: boolean;
  tool: AnalyticsTool;
  redraw: () => void;
  /** The grid's own group: a thumbnail's redraw waits for the others that land with it. */
  burst: GroupedWork;
  onRenderedCountChange?: (count: number) => void;
}

/* The thumbnail cache and the one-at-a-time render queue that fills it. */
export function useThumbnailQueue({
  entries, planRef, gridSources: { sources, sourceFor, forget }, aspects, desktopCell, fitPending, tool, redraw, burst, onRenderedCountChange,
}: ThumbnailQueueOptions) {
  const thumbnails = useRef(new Map<string, string>());
  // The raster width each cached thumbnail was rendered at, so a page re-renders
  // at a larger step when its cell grows and never at a smaller one.
  const rasterWidths = useRef(new Map<string, number>());
  const fitPendingRef = useRef(fitPending);
  fitPendingRef.current = fitPending;
  const optionsRef = useRef(thumbnailOptions(desktopCell));
  optionsRef.current = thumbnailOptions(desktopCell);
  // Each page's own raster options: a landscape page is two cells wide.
  const desktopCellRef = useRef(desktopCell);
  desktopCellRef.current = desktopCell;
  const optionsFor = useCallback((key: string) => {
    const entry = planRef.current.find((e) => e.key === key);
    const span = entry && spansTwo(entry.rotation, aspects.current.get(key)) ? 2 : 1;
    return thumbnailOptions(desktopCellRef.current, span);
  }, []);
  // A cached thumbnail counts only if it is at least as sharp as the current cell wants.
  const hasCurrent = useCallback((key: string) => thumbnails.current.has(key)
    && (rasterWidths.current.get(key) ?? 0) >= optionsFor(key).width, [optionsFor]);
  const queue = useRef<string[]>([]);
  const queued = useRef(new Set<string>());
  const rendering = useRef(false);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const fileById = (id: number) => entriesRef.current.find((e) => e.id === id);

  const releaseFile = useCallback((fileId: number) => {
    forget(fileId);
    const held = sources.current.get(fileId);
    if (held) {
      held.controller.abort();
      // oxlint-disable-next-line landmines/no-silent-catch -- best-effort cleanup of a released pdf.js source
      Promise.resolve(held.source).then((s) => s?.destroy()).catch(() => {});
      sources.current.delete(fileId);
    }
    for (const key of Array.from(thumbnails.current.keys())) {
      if (key.startsWith(`${fileId}:`)) { thumbnails.current.delete(key); rasterWidths.current.delete(key); }
    }
    queue.current = queue.current.filter((key) => !key.startsWith(`${fileId}:`));
    for (const key of Array.from(queued.current)) if (key.startsWith(`${fileId}:`)) queued.current.delete(key);
  }, []);

  // Reports the rendered count up to the parent whenever it actually moves -
  // the document heading and the Download element's "N of M rendered" both
  // read it, without either owning the thumbnail cache itself.
  const reportRenderedCount = useCallback(() => {
    if (!onRenderedCountChange) return;
    let count = 0;
    for (const entry of planRef.current) if (thumbnails.current.has(entry.key)) count += 1;
    onRenderedCountChange(count);
  }, [onRenderedCountChange]);

  // The page and the count of drawn pages change together.
  const showDrawn = useCallback(() => {
    redraw();
    reportRenderedCount();
  }, [redraw, reportRenderedCount]);

  const processQueue = useCallback(async () => {
    if (rendering.current) return;
    rendering.current = true;
    try {
      while (queue.current.length > 0) {
        const key = queue.current.shift() as string;
        queued.current.delete(key);
        if (hasCurrent(key)) continue;
        const [fileIdText, pageIndexText] = key.split(':');
        const fileId = Number(fileIdText);
        const pageIndex = Number(pageIndexText);
        const entry = fileById(fileId);
        if (!entry || entry.error) continue;
        const held = sourceFor(entry);
        // A hung render holds the whole queue, so it is reported while it goes on.
        const watch = watchStep('pdf_render', 'stall_render_thumbnail', new ThumbnailDrawStalled(toolJobName(tool), entry, pageIndex));
        held.controller.signal.addEventListener('abort', watch.done, { once: true });
        try {
          const source = await held.source;
          if (held.controller.signal.aborted) continue;
          const options = optionsFor(key);
          const dataUrl = await source.render(pageIndex, { ...options, signal: held.controller.signal });
          if (held.controller.signal.aborted) continue;
          thumbnails.current.set(key, dataUrl);
          rasterWidths.current.set(key, options.width);
          void burst.run(showDrawn); // reason: it only sets state, it never throws
        } catch (err) {
          if (!held.controller.signal.aborted) reportError('pdf_render', thumbnailFailure(`${toolJobName(tool)}DrawThumbnail`, err, entry, pageIndex), 'render_thumbnail');
          // A page that will not render stays a placeholder; the merge reports a broken file through inspectPdf.
        } finally {
          watch.done();
          held.controller.signal.removeEventListener('abort', watch.done);
        }
        // Yield so a long grid never freezes scrolling.
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    } finally {
      rendering.current = false;
      burst.flush();
    }
  }, [showDrawn, hasCurrent, optionsFor, sourceFor, tool, burst]);

  const enqueue = useCallback((key: string) => {
    if (fitPendingRef.current || hasCurrent(key) || queued.current.has(key)) return;
    queued.current.add(key);
    queue.current.push(key);
    void processQueue(); // reason: processQueue catches and reports each render failure
  }, [processQueue, hasCurrent]);

  // Release thumbnails and cancel pending renders for files that left the list.
  useEffect(() => {
    const present = new Set(entries.map((e) => e.id));
    for (const fileId of Array.from(sources.current.keys())) if (!present.has(fileId)) releaseFile(fileId);
    for (const key of Array.from(thumbnails.current.keys())) {
      if (!present.has(Number(key.split(':')[0]))) { thumbnails.current.delete(key); rasterWidths.current.delete(key); }
    }
    reportRenderedCount();
  }, [entries, releaseFile, reportRenderedCount]);

  useEffect(() => () => {
    for (const fileId of Array.from(sources.current.keys())) releaseFile(fileId);
  }, [releaseFile]);

  return { thumbnails, enqueue, fileById, rasterWidth: optionsRef.current.width };
}

interface NearViewportOptions {
  plan: PlanEntry[];
  /** The raster width a page wants now. */
  width: number;
  spanSignature: string;
  fitPending: boolean;
}

export function useRenderNearViewport(
  gridRef: RefObject<HTMLUListElement>,
  enqueue: (key: string) => void,
  { plan, width, spanSignature, fitPending }: NearViewportOptions,
): void {
  const observer = useRef<IntersectionObserver | null>(null);

  // Observe every card; render as it nears the viewport. The grid no longer
  // scrolls itself (it wraps in the page's own flow), so the observer root
  // is the viewport, not the grid element.
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid) return undefined;
    observer.current?.disconnect();
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver((records) => {
      for (const record of records) {
        if (!record.isIntersecting) continue;
        const key = (record.target as HTMLElement).dataset.key;
        if (key) enqueue(key);
      }
    }, { root: null, rootMargin: `${NEAR_VIEWPORT_PX}px 0px ${NEAR_VIEWPORT_PX}px 0px` });
    observer.current = io;
    for (const card of Array.from(grid.querySelectorAll('[data-key]'))) io.observe(card);
    // The observer only reports on a rendering frame, and a hidden document
    // (a background tab, a page opened from a link and left) gets none: the
    // cells in view stayed dashed until something moved. One geometric pass
    // now, and again when the document becomes visible, covers what the
    // observer will not say; it costs one rect read per cell.
    const scanVisible = () => {
      const from = -NEAR_VIEWPORT_PX;
      const to = window.innerHeight + NEAR_VIEWPORT_PX;
      for (const card of Array.from(grid.querySelectorAll<HTMLElement>('[data-key]'))) {
        const rect = card.getBoundingClientRect();
        // A cell with no size has no place on screen yet (jsdom, or a grid
        // still hidden); the observer reports on it once it has one.
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.bottom >= from && rect.top <= to && card.dataset.key) enqueue(card.dataset.key);
      }
    };
    scanVisible();
    const onVisible = () => { if (document.visibilityState === 'visible') scanVisible(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisible);
    };
  // A larger raster step (the cell grew) rescans so visible pages sharpen.
  }, [plan, enqueue, gridRef, width, spanSignature, fitPending]);
}
