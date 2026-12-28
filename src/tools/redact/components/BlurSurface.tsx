import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useContext, useLayoutEffect, useRef } from 'preact/hooks';
import type { NodeRenderContext } from '#editor/registry/types.ts';
import type { BlurElement, BlurStrokeElement } from '#editor/model/editorModel.ts';
import { BLUR_MAX, blurRadiusPx, type BlurStrength } from '#editor/model/blurStrength.ts';
import { brushLook } from '#editor/registry/redactionSurface.ts';
import { madeUpBlur, releaseCanvas, shapeOn } from '../lib/madeUpBlur.ts';
import { isCover, type RedactCoverElement, type RedactElement } from '../lib/redactElements.ts';
import { pageCanvas } from '../lib/pageCanvas.ts';
import styles from './BlurSurface.module.css';

const STRENGTH = 'blur-strength';
const NO_COVERS: readonly RedactCoverElement[] = [];
const PageCovers = createContext(NO_COVERS);

/** The covers on one page, for the blurs among them: each is made from the page as it will be saved, with the others on it. */
export function PageCoversProvider({ elements, children }: { elements: readonly RedactElement[]; children: ComponentChildren }) {
  return <PageCovers.Provider value={elements.filter(isCover)}>{children}</PageCovers.Provider>;
}

/**
 * The other covers close enough to show in this blur. The same ones stay the same list, so an edit elsewhere on the page
 * repaints nothing here. `reach` is a share of the page's width, tripled down the page, which may be that much lower than wide.
 */
function useCoversNear(element: BlurElement | BlurStrokeElement, pageWidthPt: number): readonly RedactCoverElement[] {
  const last = useRef(NO_COVERS);
  const heightPt = (element.height / 100) * pageWidthPt * 3;
  const reach = pageWidthPt > 0 ? (300 * blurRadiusPx(BLUR_MAX, heightPt, 1)) / pageWidthPt : 100;
  const near = useContext(PageCovers).filter((other) => other.id !== element.id
    && other.left < element.left + element.width + reach && other.left + other.width > element.left - reach
    && other.top < element.top + element.height + 3 * reach && other.top + other.height > element.top - 3 * reach);
  if (near.length !== last.current.length || near.some((cover, i) => cover !== last.current[i])) last.current = near;
  return last.current;
}

/**
 * The slider's live paint. While the knob moves, only the box's own canvas is redrawn (the gesture golden rule: no state,
 * no store per input event); the one commit on release draws the same picture again. The box is found by its id, so it works
 * from a toolbar outside the box. Returns whether there was a box to paint.
 */
export function paintBlurStrength(root: ParentNode, elementId: string, strength: number): boolean {
  const box = Array.from(root.querySelectorAll<HTMLElement>('[data-redact-box-id]')).find((node) => node.dataset.redactBoxId === elementId);
  const canvas = box?.querySelector('[data-blur-surface]');
  canvas?.dispatchEvent(new CustomEvent(STRENGTH, { detail: strength }));
  return Boolean(canvas);
}

/** A blur has no detail finer than its radius, so a box keeps this many pixels a radius and a page of large ones stays light on a phone. */
const PIXELS_PER_RADIUS = 6;

function paint(canvas: HTMLCanvasElement, element: BlurElement | BlurStrokeElement, covers: readonly RedactCoverElement[], pageWidthPt: number, strength: BlurStrength | undefined = element.strength) {
  const page = pageCanvas(canvas.closest('[data-page-wrapper]'));
  if (!page?.width || !page.height) return;
  const scale = pageWidthPt > 0 ? page.width / pageWidthPt : 1;
  const shape = shapeOn(element, page, scale);
  // A stroke's own edge is sharp, so it keeps every pixel.
  const size = shape.stroke ? 1 : Math.min(1, PIXELS_PER_RADIUS / blurRadiusPx(strength, shape.h, scale));
  const { blurred, under, x, y } = madeUpBlur(page, element, scale, { strength, others: covers, size });
  canvas.width = Math.max(1, Math.round(shape.w * size));
  canvas.height = Math.max(1, Math.round(shape.h * size));
  canvas.getContext('2d')!.drawImage(blurred, (shape.x - x) * size, (shape.y - y) * size, shape.w * size, shape.h * size, 0, 0, canvas.width, canvas.height);
  releaseCanvas(blurred);
  releaseCanvas(under);
}

/**
 * A blur box or brush stroke on screen, painted by the code that paints the saved file (madeUpBlur.ts), so both show the
 * same made-up smear. Until its page is drawn a box is plain grey.
 */
export default function BlurSurface({ element, pageWidthPoints }: Pick<NodeRenderContext<BlurElement | BlurStrokeElement>, 'element' | 'pageWidthPoints'>) {
  const ref = useRef<HTMLCanvasElement>(null);
  const covers = useCoversNear(element, pageWidthPoints);
  const isStroke = element.type === 'blurStroke';
  const roundEnds = element.type === 'blur' ? element.roundEnds : undefined;

  useLayoutEffect(() => {
    const canvas = ref.current!;
    const page = canvas.closest('[data-page-wrapper]');
    const draw = () => paint(canvas, element, covers, pageWidthPoints);
    const drawStrength = (event: Event) => paint(canvas, element, covers, pageWidthPoints, (event as CustomEvent<number>).detail);
    draw();
    page?.addEventListener('page-painted', draw);
    canvas.addEventListener(STRENGTH, drawStrength);
    return () => {
      page?.removeEventListener('page-painted', draw);
      canvas.removeEventListener(STRENGTH, drawStrength);
    };
  }, [element, covers, pageWidthPoints]);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    return () => releaseCanvas(canvas);
  }, []);

  return (
    <div className={`${styles.surface}${isStroke ? '' : ` ${styles.box}`}`} style={roundEnds && brushLook(roundEnds)}>
      <canvas ref={ref} className={styles.paint} data-blur-surface aria-hidden="true" />
    </div>
  );
}
