import { useCallback, useEffect, useRef } from 'preact/hooks';
import { sampleRingColor } from '#editor-ui/whiteout/pageSampling.ts';
import type { PercentBox } from '#editor-ui/whiteout/pageColor.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import { readColours } from '../lib/unreadColour.ts';
import type { RedactAction } from '../state/redactState.ts';
import { pageCanvas } from '../lib/pageCanvas.ts';
import { blurBasisUnder } from '../lib/blurBasisUnder.ts';
import { readBases, type MeasureBasis } from '../lib/blurBasis.ts';

/**
 * RED-51: the page's colour just outside a box, read from that page's canvas. PDK-165: only a page that has been drawn can
 * be read, so a box placed on one that has not gets its colour here, as soon as the page is drawn.
 * `measureBasis` reads how tall the words under a box are from the same canvas, for a blur's strength, and waits for the page the same way.
 */
export default function usePageColours({ elements, dispatch, pageWrapperRefs }: {
  elements: readonly RedactElement[];
  dispatch: (action: RedactAction) => void;
  pageWrapperRefs: { current: (HTMLElement | null)[] };
}) {
  const paintedRef = useRef(new Set<number>());
  const elementsRef = useRef(elements);
  elementsRef.current = elements;

  const samplePage = (pageIndex: number, box: PercentBox) =>
    (paintedRef.current.has(pageIndex) ? sampleRingColor(pageCanvas(pageWrapperRefs.current[pageIndex]), box) : undefined);

  const measureBasis: MeasureBasis = (pageIndex, box) =>
    (paintedRef.current.has(pageIndex) ? blurBasisUnder(pageCanvas(pageWrapperRefs.current[pageIndex]), box) : undefined);

  const readWaiting = () => {
    const colours = readColours(elementsRef.current, (element) => samplePage(element.pageIndex, element));
    if (colours.size > 0) dispatch({ type: 'COLOURS_READ', colours });
    const bases = readBases(elementsRef.current, measureBasis);
    if (bases.size > 0) dispatch({ type: 'BLUR_BASES_READ', bases });
  };
  useEffect(readWaiting, [elements]);

  const handlePagePainted = useCallback((index: number) => {
    paintedRef.current.add(index);
    readWaiting();
  }, []);
  const handlePageReleased = useCallback((index: number) => { paintedRef.current.delete(index); }, []);

  return { samplePage, measureBasis, handlePagePainted, handlePageReleased };
}
