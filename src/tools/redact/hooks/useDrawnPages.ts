import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { drawnPageBytes, drawnPagesBudget, pagesToDraw, type ShownPages } from '../lib/pageBudget.ts';
import type { PageSizesPt } from './usePageSizesPt.ts';

const NO_PAGES: ReadonlySet<number> = new Set();
const START: ShownPages = { first: 0, last: 0 };

/** What the pages of one document were given after one of them could not be drawn. */
interface Squeeze { document: PDFDocumentProxy | null; halvings: number; softer: ReadonlySet<number> }

/**
 * PDK-165: decides which pages are drawn, within a fixed amount of memory (pageBudget.ts). It watches which pages are on
 * screen; the viewport is the observer's root, which also holds in full screen, where the workspace scrolls instead.
 */
export default function useDrawnPages({ pdfDocument, numPages, pageSizes, pageWrapperRefs, memoryGb = (navigator as { deviceMemory?: number }).deviceMemory }: {
  pdfDocument: PDFDocumentProxy | null;
  numPages: number;
  pageSizes: PageSizesPt;
  pageWrapperRefs: { current: (HTMLElement | null)[] };
  /** The device's memory as the browser says it. */
  memoryGb?: number;
}) {
  const [view, setView] = useState<{ document: PDFDocumentProxy | null; shown: ShownPages; width: number }>({ document: null, shown: START, width: 0 });
  const [squeeze, setSqueeze] = useState<Squeeze>({ document: null, halvings: 0, softer: NO_PAGES });
  const drawnRef = useRef<{ document: PDFDocumentProxy | null; pages: ReadonlySet<number> }>({ document: null, pages: NO_PAGES });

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
    const pages = new Map(wrappers.map((wrapper, index) => [wrapper as Element | null, index]));
    const seen = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const index = pages.get(entry.target)!;
        if (entry.isIntersecting) onScreen.add(index);
        else onScreen.delete(index);
      }
      // Past the last page (the questions under the tool, say) the pages last seen stay drawn.
      if (onScreen.size > 0) update({ shown: { first: Math.min(...onScreen), last: Math.max(...onScreen) } });
    });
    for (const wrapper of wrappers) if (wrapper) seen.observe(wrapper);

    const sized = new ResizeObserver(([entry]) => update({ width: entry.contentRect.width }));
    sized.observe(firstWrapper);
    return () => {
      seen.disconnect();
      sized.disconnect();
    };
  }, [pdfDocument, numPages]);

  const current = view.document === pdfDocument;
  const { halvings, softer } = squeeze.document === pdfDocument ? squeeze : { halvings: 0, softer: NO_PAGES };
  const width = current ? view.width : 0;
  const place = pageSizes.find(Boolean);
  const costs = place && width > 0
    ? pageSizes.map((size) => {
      const { width: unitWidth, height: unitHeight } = size ?? place;
      return drawnPageBytes({ unitWidth, unitHeight, cssWidth: width, dpr: window.devicePixelRatio });
    })
    : null;
  const drawn = pagesToDraw({
    costs,
    count: numPages,
    shown: current ? view.shown : START,
    drawn: drawnRef.current.document === pdfDocument ? drawnRef.current.pages : NO_PAGES,
    budget: drawnPagesBudget(memoryGb) / 2 ** halvings,
  });
  // Asking again with the answer gives the same answer, so a render that is repeated changes nothing.
  drawnRef.current = { document: pdfDocument, pages: drawn };

  /** A page the device would not draw: the others get half the room, and this one is tried once more, less sharply. */
  const handlePaintFailed = useCallback((index: number) => {
    setSqueeze((was) => {
      const from = was.document === pdfDocument ? was : { document: pdfDocument, halvings: 0, softer: NO_PAGES };
      if (from.softer.has(index)) return was;
      return { document: pdfDocument, halvings: from.halvings + 1, softer: new Set([...from.softer, index]) };
    });
  }, [pdfDocument]);

  return { drawn, softer, handlePaintFailed };
}

export type DrawnPages = ReturnType<typeof useDrawnPages>;
