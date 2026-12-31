import type { PDFDocumentProxy } from 'pdfjs-dist';
import PdfPageCanvas from '#editor-ui/PdfPageCanvas.tsx';
import PagePaper from '#editor-ui/pageWindow/PagePaper.tsx';
import type { DrawnPages } from '#editor-ui/pageWindow/useDrawnPages.ts';
import type { PageGeometry } from '#editor/geometry/coords.ts';

/** The page itself: its canvas while the page window keeps it drawn, else its place, with a soft copy once it has been let go. */
export default function DrawnPage({ pdfDocument, pageIndex, geometry, turn, drawing }: {
  pdfDocument: PDFDocumentProxy | null;
  pageIndex: number;
  geometry: PageGeometry | undefined;
  /** The quarter turns the person gave the page. */
  turn: number;
  drawing: DrawnPages;
}) {
  const drawn = drawing.drawn.has(pageIndex);
  return (
    <PagePaper
      index={pageIndex} shape={drawing.shapeOf(pageIndex)} pdfDocument={pdfDocument} look={pdfDocument} turn={turn}
      drawn={drawn} copyPixels={drawing.copyPixels} onPainted={drawing.handlePainted} onReleased={drawing.handleReleased}
    >
      {drawn && (
        <PdfPageCanvas
          pdfDocument={pdfDocument} pageNum={pageIndex + 1} pageGeometry={geometry} softer={drawing.softer.has(pageIndex)}
          onPaintFailed={(error) => drawing.handlePaintFailed(pageIndex, error)}
        />
      )}
    </PagePaper>
  );
}
