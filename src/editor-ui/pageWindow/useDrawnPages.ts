import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useStallWatch } from '#lib/hooks/useStallWatch.ts';
import { DocumentError, type Facts } from '#lib/telemetry/diagnosedError.ts';
import { known } from '#lib/telemetry/failed.ts';
import { onceSettled } from './settledView.ts';
import { ERROR_PREFIX, REPORT_AREA, isDeviceTrouble, type PageWindowTool } from './pageLimit.ts';
import { drawnPageBytes, drawnPagePixels, pageCopyPixels, pagesForNow, pagesToDraw, type PageSizesPt, type ShownPages } from './pageBudget.ts';

const NO_PAGES: ReadonlySet<number> = new Set();
const START: ShownPages = { first: 0, last: 0 };
/** The shape a page holds until the sizes are read. */
const A4 = { width: 595, height: 842 };

/** Pages are waiting to be drawn and none has been for a while. Reported, which also lowers the limit (usePageLimit.ts). */
class PagesStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor(tool: PageWindowTool, { limitMs }: { limitMs: number }) {
    super(`${ERROR_PREFIX[tool]}PagesStalled`, 'pages are waiting to be drawn and none has been for a while', { bytes: 'unknown', pages: 'unknown' }, { limitMs });
  }
}

const MB = 1024 ** 2;

/**
 * What a stalled drawing looked like, to tell a slow device from a hang in our code. `sized: false` means the pages could not
 * be costed: with a width of 0 the page was never measured on screen; with a width, not every page size had been read, and
 * `sizes_read_pages` says how many had. Pages done but some still waiting point at a slow device.
 * Counts of pages carry `_pages` so a report bands them (factBands.ts); nothing here comes from the document's contents.
 */
function stallFacts({ bytes, numPages, wanted, done, shown, width, sized, sizesRead, softer, limit }: {
  bytes: number | undefined; numPages: number; wanted: ReadonlySet<number>; done: ReadonlySet<number>; shown: ShownPages; width: number; sized: boolean; sizesRead: number;
  softer: ReadonlySet<number>; limit: number;
}): Facts {
  const waiting = [...wanted].filter((page) => !done.has(page));
  return {
    bytes: known(bytes),
    pages: numPages,
    wanted_pages: wanted.size,
    done_pages: wanted.size - waiting.length,
    waiting_pages: waiting.length,
    softer_pages: softer.size,
    // Where the view is, banded too: an exact place would tell the page count the band hides.
    before_view_pages: shown.first,
    in_view_pages: shown.last - shown.first + 1,
    // In the view last drawn for (settledView.ts), whether a page on screen was still waiting, or only pages further on. A page that failed to draw counts as done.
    in_view_waiting_pages: waiting.filter((page) => page >= shown.first && page <= shown.last).length,
    width_css: width,
    sized,
    sizes_read_pages: sizesRead,
    dpr: window.devicePixelRatio,
    limit_mb: Math.round(limit / MB),
  };
}

/**
 * PDK-165: decides which pages are drawn, within a fixed amount of memory (pageBudget.ts). It watches which pages are on
 * screen; the viewport is the observer's root, which also holds in full screen, where the workspace scrolls instead.
 */
export default function useDrawnPages({ tool, pdfDocument, numPages, pageSizes, sizesRead, pageWrapperRefs, limit, bytes, widths }: {
  tool: PageWindowTool;
  pdfDocument: PDFDocumentProxy | null;
  numPages: number;
  pageSizes: PageSizesPt;
  /** How many pages have given their size so far, for the stall report. */
  sizesRead: { current: number };
  pageWrapperRefs: { current: (HTMLElement | null)[] };
  /** The most memory drawn pages may take, in bytes. */
  limit: number;
  /** The open file's size, for the stall report. */
  bytes?: number;
  /** Each page's CSS width, where pages differ. Without it the first page is measured on screen and stands for all. */
  widths?: readonly number[];
}) {
  const [view, setView] = useState<{ document: PDFDocumentProxy | null; shown: ShownPages; width: number }>({ document: null, shown: START, width: 0 });
  const [refused, setRefused] = useState<{ document: PDFDocumentProxy | null; softer: ReadonlySet<number> }>({ document: null, softer: NO_PAGES });
  const doneRef = useRef(new Set<number>()); // pages drawn, or that could not be
  const doneOfRef = useRef(pdfDocument);
  if (doneOfRef.current !== pdfDocument) {
    // Another file has nothing drawn yet. Its first render must know, or it starts every page at once.
    doneOfRef.current = pdfDocument;
    doneRef.current = new Set();
  }
  const [, setDoneCount] = useState(0); // a page done lets the next one start
  // Read when the time is up, so it says how the drawing stood then. The watch keeps its first callback, hence the ref.
  const factsRef = useRef<() => Facts>(() => ({}));
  const stall = useStallWatch(REPORT_AREA[tool], 'stall_draw_pages', () => new PagesStalled(tool, { limitMs: 30_000 }), () => factsRef.current());
  const watchedRef = useRef(false);

  useEffect(() => {
    const wrappers = pageWrapperRefs.current.slice(0, numPages);
    const firstWrapper = wrappers[0];
    if (!pdfDocument || !firstWrapper) return;
    const update = (next: Partial<{ shown: ShownPages; width: number }>) => setView((was) => {
      const from = was.document === pdfDocument ? was : { document: pdfDocument, shown: START, width: 0 };
      const shown = next.shown ?? from.shown;
      const width = next.width ?? from.width;
      const same = was === from && shown.first === from.shown.first && shown.last === from.shown.last && width === from.width;
      return same ? was : { document: pdfDocument, shown, width };
    });

    const onScreen = new Set<number>();
    const settled = onceSettled((shown) => update({ shown }));
    const pages = new Map(wrappers.map((wrapper, index) => [wrapper as Element | null, index]));
    const seen = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const index = pages.get(entry.target)!;
        if (entry.isIntersecting) onScreen.add(index);
        else onScreen.delete(index);
      }
      // Past the last page (the questions under the tool, say) the pages last seen stay drawn.
      if (onScreen.size > 0) settled.see({ first: Math.min(...onScreen), last: Math.max(...onScreen) });
    });
    for (const wrapper of wrappers) if (wrapper) seen.observe(wrapper);

    // Whole pixels, as the canvas reads its own width (clientWidth), so both pick the same sharpness.
    const sized = widths ? null : new ResizeObserver(([entry]) => update({ width: Math.round(entry.contentRect.width) }));
    sized?.observe(firstWrapper);
    return () => {
      settled.stop();
      seen.disconnect();
      sized?.disconnect();
    };
  }, [pdfDocument, numPages, !!widths]);

  const current = view.document === pdfDocument;
  const softer = refused.document === pdfDocument ? refused.softer : NO_PAGES;
  const width = current ? view.width : 0;
  const place = pageSizes.find(Boolean);
  /** A page's width on screen; 0 while it is not measured yet. */
  const widthOf = (index: number) => (widths ? widths[index] ?? 0 : width);
  const costs = place && pageSizes.every((_, index) => widthOf(index) > 0)
    ? pageSizes.map((size, index) => {
      const { width: unitWidth, height: unitHeight } = size ?? place;
      return drawnPageBytes({ unitWidth, unitHeight, cssWidth: widthOf(index), dpr: window.devicePixelRatio });
    })
    : null;
  const shown = current ? view.shown : START;
  const wanted = pagesToDraw({
    costs,
    count: numPages,
    shown,
    drawn: doneRef.current,
    limit,
  });
  const near = pagesForNow({ wanted, done: doneRef.current, shown });
  const heldRef = useRef<number | null>(null);
  const held = heldRef.current;
  const drawn = held !== null && doneRef.current.has(held) && !near.has(held) ? new Set([...near, held]) : near;
  const drawnRef = useRef(drawn);
  drawnRef.current = drawn;
  factsRef.current = () => stallFacts({ bytes, numPages, wanted, done: doneRef.current, shown, width: widthOf(shown.first), sized: costs !== null, sizesRead: sizesRead.current, softer, limit });

  /** Watches for silence: every page that gets done starts the wait again. A re-render does not. */
  const watch = useCallback((again: boolean) => {
    const waiting = [...drawnRef.current].some((page) => !doneRef.current.has(page));
    if (waiting && (again || !watchedRef.current)) stall.arm();
    if (!waiting) stall.disarm();
    watchedRef.current = waiting;
  }, []);
  // Another file starts its own wait, not the end of the one before.
  useEffect(() => {
    stall.disarm();
    watchedRef.current = false;
  }, [pdfDocument]);
  useEffect(() => watch(false));

  const handlePainted = useCallback((index: number) => {
    doneRef.current.add(index);
    setDoneCount((count) => count + 1);
    watch(true);
  }, []);
  const handleReleased = useCallback((index: number) => { doneRef.current.delete(index); }, []);

  const isPainted = useCallback((index: number) => doneRef.current.has(index), []);

  /** Keeps a page drawn while the press on it lasts: a mark reads the page it is drawn on, wherever the scroll goes meanwhile. */
  const hold = useCallback((index: number) => {
    heldRef.current = index;
    const release = () => {
      heldRef.current = null;
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  }, []);

  /** A page the device had no room for is tried once more, less sharply. One the file itself spoils would only fail again. */
  const handlePaintFailed = useCallback((index: number, error: unknown) => {
    handlePainted(index);
    if (!isDeviceTrouble(error)) return;
    setRefused((was) => {
      const before = was.document === pdfDocument ? was.softer : NO_PAGES;
      return before.has(index) ? was : { document: pdfDocument, softer: new Set([...before, index]) };
    });
  }, [pdfDocument]);

  /** The shape each page's drawing will have, so a page holds it before it is drawn and after it is let go. */
  const shapeOf = (index: number) => {
    const size = pageSizes[index] ?? place ?? A4;
    const cssWidth = widthOf(index);
    if (!(cssWidth > 0)) return `${size.width} / ${size.height}`;
    const pixels = drawnPagePixels({ unitWidth: size.width, unitHeight: size.height, cssWidth: softer.has(index) ? 0 : cssWidth, dpr: window.devicePixelRatio });
    return `${pixels.width} / ${pixels.height}`;
  };

  return { drawn, softer, shapeOf, copyPixels: pageCopyPixels(numPages, limit), isPainted, hold, handlePainted, handleReleased, handlePaintFailed };
}

export type DrawnPages = ReturnType<typeof useDrawnPages>;
