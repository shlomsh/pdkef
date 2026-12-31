import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import styles from './PagePaper.module.css';

/** When one page's drawing started and ended, in `performance.now()` time. */
interface PageTimes { startedAt: number; endedAt: number }

/** A small copy of a drawn page. None when the device gives no canvas for it: the paper stays white then. */
function softCopy(canvas: HTMLCanvasElement, pixels: number): HTMLCanvasElement | null {
  const scale = Math.min(1, Math.sqrt(pixels / (canvas.width * canvas.height)));
  const copy = document.createElement('canvas');
  copy.width = Math.max(1, Math.floor(canvas.width * scale));
  copy.height = Math.max(1, Math.floor(canvas.height * scale));
  const context = copy.getContext('2d');
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, 0, 0, copy.width, copy.height);
  return copy;
}

/** A canvas with no pixels gives its memory back at once, not when the browser next tidies up. */
function emptyCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * The paper a page is drawn on. It keeps the page's place whether or not the page is drawn, so nothing moves when a far
 * page is let go and drawn again (PDK-165), and it shows a soft copy of a page let go until that page is drawn again.
 * `children` is the page's canvas, there only while the page is drawn.
 */
export default function PagePaper({ index, shape, pdfDocument, look, drawn, turn = 0, copyPixels, onDrawn, onPainted, onReleased, children }: {
  index: number;
  /** The page's shape as its drawing will have it, as a CSS aspect ratio, so drawing it moves nothing. */
  shape: string;
  /** The open file: a copy never outlives it. */
  pdfDocument: PDFDocumentProxy | null;
  /** What the page is drawn from: the file, or its Delete preview. A copy never outlives it, so a delete or an undo never
   * shows what the page no longer looks like. */
  look: PDFDocumentProxy | null;
  drawn: boolean;
  /** The quarter turns, or degrees, the page is shown at. A copy never outlives it, as with `look`. */
  turn?: number;
  /** How many pixels the soft copy may have. */
  copyPixels: number;
  /** Told how long a drawing took, where the drawing says. */
  onDrawn?: (page: PageTimes) => void;
  onPainted: (index: number) => void;
  onReleased: (index: number) => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const copyRef = useRef<HTMLDivElement | null>(null);
  const now = useRef({ drawn, pdfDocument, look, turn, copyPixels });
  now.current = { drawn, pdfDocument, look, turn, copyPixels };

  const showCopy = (copy: HTMLCanvasElement | null) => {
    const holder = copyRef.current;
    if (!holder) return;
    for (const old of holder.querySelectorAll<HTMLCanvasElement>('canvas')) emptyCanvas(old);
    holder.replaceChildren(...(copy ? [copy] : []));
  };

  useLayoutEffect(() => () => showCopy(null), [pdfDocument, look, turn]);

  useEffect(() => {
    const paper = ref.current;
    if (!drawn || !paper) return undefined;
    const canvas = paper.querySelector<HTMLCanvasElement>(':scope > canvas');
    let paintedFrom: unknown = null;
    let paintedTurn = 0;
    const handlePainted = (event: Event) => {
      const detail = (event as CustomEvent<({ pdfDocument?: unknown } & Partial<PageTimes>) | null>).detail;
      paintedFrom = detail?.pdfDocument;
      paintedTurn = now.current.turn;
      if (detail?.startedAt !== undefined && detail.endedAt !== undefined) onDrawn?.({ startedAt: detail.startedAt, endedAt: detail.endedAt });
      showCopy(null);
      onPainted(index);
    };
    paper.addEventListener('page-painted', handlePainted);
    return () => {
      paper.removeEventListener('page-painted', handlePainted);
      onReleased(index);
      // Let go while its file is still open, not closed with it, and showing what the page looks like now, not before a delete or a turn.
      if (!canvas) return;
      if (paintedFrom && paintedFrom === now.current.look && paintedTurn === now.current.turn && !now.current.drawn && now.current.pdfDocument === pdfDocument) {
        showCopy(softCopy(canvas, now.current.copyPixels));
      }
      emptyCanvas(canvas);
    };
  }, [drawn, index, pdfDocument]);

  return (
    <div ref={ref} className={styles['page-paper']} style={{ aspectRatio: shape }}>
      {/* First, so that whoever reads the page's colour while it is being drawn reads the copy it shows. */}
      <div ref={copyRef} className={styles['page-copy']} data-page-copy />
      {children}
    </div>
  );
}
