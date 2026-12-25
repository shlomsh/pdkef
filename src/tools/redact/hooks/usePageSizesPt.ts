import { useEffect, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';

interface PageSizePt { width: number; height: number }

/** One entry a page, undefined for a page whose size could not be read; empty until every page has been asked. */
export type PageSizesPt = readonly (PageSizePt | undefined)[];

const NONE: PageSizesPt = [];

/**
 * Each page's size in PDF points, as displayed (rotation applied). PDK-165: a page that is not drawn holds its place with
 * it, so every page is asked, its size only. RED-24 sizes a blur from its own height in points, RED-32 keeps a brush
 * stroke round on any page, and RED-43's arrow keys move a box by points.
 *
 * `sizesRead` counts the sizes read so far, failed reads left out, for the report of a drawing that stalls: the sizes themselves come all at once.
 */
export default function usePageSizesPt(pdfDocument: PDFDocumentProxy | null, numPages: number, sizesRead: { current: number }): PageSizesPt {
  const [read, setRead] = useState<{ document: PDFDocumentProxy | null; sizes: PageSizesPt }>({ document: null, sizes: NONE });

  useEffect(() => {
    sizesRead.current = 0;
    if (!pdfDocument) return;
    let current = true;
    void (async () => { // reason: each page's read catches and reports its own failure
      const sizes: (PageSizePt | undefined)[] = [];
      let reported = false;
      for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
        try {
          const page = await pdfDocument.getPage(pageNum);
          const { width, height } = page.getViewport({ scale: 1 });
          sizes.push({ width, height });
        } catch (error) {
          if (!current) return;
          if (!reported) reportError('redact', documentFailed('RedactReadPageSize', error, { bytes: 'unknown', pages: numPages, page: pageNum }), 'read_page_sizes');
          reported = true;
          // Without a size the page holds the first page's place, a blur box draws its plain fraction, a stroke assumes
          // a Letter page, and the arrow keys leave a box where it is; the export is unaffected.
          console.error('Redact could not read a page size', error);
          sizes.push(undefined);
        }
        if (!current) return;
        if (sizes[pageNum - 1]) sizesRead.current += 1;
      }
      setRead({ document: pdfDocument, sizes });
    })();
    return () => {
      current = false;
    };
  }, [pdfDocument, numPages]);

  return read.document === pdfDocument ? read.sizes : NONE;
}
