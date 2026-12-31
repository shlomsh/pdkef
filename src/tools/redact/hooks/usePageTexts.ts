import { useEffect, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { readSearchablePage } from '../lib/find/readSearchablePage.ts';
import type { SearchablePage } from '../lib/find/findMatches.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';

type PageTextsState =
  | { status: 'idle' | 'reading'; pages: SearchablePage[] }
  | { status: 'ready'; pages: SearchablePage[] }
  | { status: 'failed'; pages: SearchablePage[] };

/** How often the pages read so far are shown: ones read before come all at once, and each showing draws the tool again. */
const SHOW_EVERY_MS = 100;

const IDLE: PageTextsState = { status: 'idle', pages: [] };

/**
 * Every page's searchable text, read once per document and only after
 * `enabled` first turns true (the find panel opens), so a person who never
 * searches never pays for it. Pages fill in as they are read.
 */
export default function usePageTexts(
  pdfDocument: PDFDocumentProxy | null,
  numPages: number,
  enabled: boolean,
): PageTextsState {
  const [read, setRead] = useState<{ document: PDFDocumentProxy | null; state: PageTextsState }>({ document: null, state: IDLE });
  const setState = (next: PageTextsState) => setRead({ document: pdfDocument, state: next });
  const started = useRef<PDFDocumentProxy | null>(null);

  useEffect(() => {
    if (!enabled || !pdfDocument || started.current === pdfDocument) return;
    started.current = pdfDocument;
    let current = true;
    let finished = false;
    setState({ status: 'reading', pages: [] });
    (async () => {
      const pages: SearchablePage[] = [];
      let shownAt = performance.now();
      try {
        const pdfjs = await getPdfjs();
        for (let pageIndex = 0; pageIndex < numPages; pageIndex += 1) {
          // Its glyphs are null where they can't be read: its boxes are estimated.
          const page = await readSearchablePage(pdfjs, pdfDocument, pageIndex, { report: { pages: numPages } });
          if (!current) return;
          pages.push(page);
          if (performance.now() - shownAt < SHOW_EVERY_MS) continue;
          shownAt = performance.now();
          setState({ status: 'reading', pages: [...pages] });
        }
        finished = true;
        if (current) setState({ status: 'ready', pages });
      } catch (error) {
        reportError('redact', documentFailed('RedactFindReadText', error, { bytes: 'unknown', pages: numPages, read_pages: pages.length, page: pages.length + 1 }), 'read_page_text');
        console.error('Find could not read the page text', error);
        if (current) setState({ status: 'failed', pages });
      }
    })();
    return () => {
      current = false;
      // A finished read stays: closing and reopening Find must not read the
      // document again. An unfinished one (closed mid-read, or the document
      // changed) is dropped so the next open starts it afresh.
      if (started.current === pdfDocument && !finished) started.current = null;
    };
  }, [pdfDocument, numPages, enabled]);

  // Pages read from a document that has since been replaced are never shown.
  return read.document === pdfDocument ? read.state : IDLE;
}
