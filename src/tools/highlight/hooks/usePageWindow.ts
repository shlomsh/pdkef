import { useMemo, useRef } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import useDrawnPages from '#editor-ui/pageWindow/useDrawnPages.ts';
import useCurrentPage from '#editor-ui/hooks/useCurrentPage.js';
import type { WorkspaceZoom } from './useWorkspaceZoom.ts';

/** The page cards as the reader moves through them: the page being read in full screen, and the pages kept drawn, those near the view within the device's memory (pageBudget.ts). Pages can differ in width, and each grows with the zoom. */
export function usePageWindow({ pdfDocument, zoom: { pages, sizes, zoom }, limit, bytes, numPages, workspaceRef, fullscreen }: {
  pdfDocument: PDFDocumentProxy;
  zoom: Pick<WorkspaceZoom, 'pages' | 'sizes' | 'zoom'>;
  /** The most memory drawn pages may take, in bytes. */
  limit: number;
  /** The open file's size, for the report of a drawing that stalls. */
  bytes?: number;
  numPages: number;
  workspaceRef: { current: HTMLElement | null };
  fullscreen: boolean;
}) {
  const pageRefs = useRef<(HTMLDivElement | null)[]>([]); // the page cards, headers and all
  const currentPage = useCurrentPage({ active: fullscreen, rootRef: workspaceRef, pageRefs, numPages });
  const pageWrapperRefs = useRef<(HTMLElement | null)[]>([]);
  // Whole pixels, as the canvas reads its own width.
  const widths = useMemo(() => pages.map((page) => Math.round(page.width * zoom)), [pages, zoom]);
  const sizesRead = useRef(0);
  sizesRead.current = sizes.length;
  // The page cards exist only once every size is read, so the window counts those, not the document's pages.
  const drawing = useDrawnPages({ tool: 'highlight', pdfDocument, numPages: pages.length, pageSizes: sizes, sizesRead, pageWrapperRefs, limit, bytes, widths });
  return { pageRefs, currentPage, drawing, wrapperRef: (index: number) => (node: HTMLElement | null) => { pageWrapperRefs.current[index] = node; } };
}
