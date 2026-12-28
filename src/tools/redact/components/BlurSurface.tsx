import { useLayoutEffect, useRef } from 'preact/hooks';
import type { NodeRenderContext } from '#editor/registry/types.ts';
import type { BlurElement, BlurStrokeElement } from '#editor/model/editorModel.ts';
import { brushLook } from '#editor/registry/redactionSurface.ts';
import { madeUpBlur, releaseCanvas, shapeOn } from '../lib/madeUpBlur.ts';
import { pageCanvas } from '../lib/pageCanvas.ts';
import styles from './BlurSurface.module.css';

const STRENGTH = 'blur-strength';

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

function paint(canvas: HTMLCanvasElement, element: BlurElement | BlurStrokeElement, pageWidthPt: number, strength = element.strength) {
  const page = pageCanvas(canvas.closest('[data-page-wrapper]'));
  if (!page?.width || !page.height) return;
  const scale = pageWidthPt > 0 ? page.width / pageWidthPt : 1;
  const shape = shapeOn(element, page, scale);
  const { blurred, under, x, y } = madeUpBlur(page, element, scale, strength);
  canvas.width = Math.max(1, Math.round(shape.w));
  canvas.height = Math.max(1, Math.round(shape.h));
  canvas.getContext('2d')!.drawImage(blurred, shape.x - x, shape.y - y, shape.w, shape.h, 0, 0, canvas.width, canvas.height);
  releaseCanvas(blurred);
  releaseCanvas(under);
}

/**
 * A blur box or brush stroke on screen, painted by the code that paints the saved file (madeUpBlur.ts), so both show the
 * same made-up smear. Until its page is drawn there is nothing to cover, and it stays clear.
 */
export default function BlurSurface({ element, pageWidthPoints }: Pick<NodeRenderContext<BlurElement | BlurStrokeElement>, 'element' | 'pageWidthPoints'>) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { id, left, top, width, height, strength } = element;
  const points = element.type === 'blurStroke' ? element.points : undefined;
  const roundEnds = element.type === 'blur' ? element.roundEnds : undefined;

  useLayoutEffect(() => {
    const canvas = ref.current!;
    const page = canvas.closest('[data-page-wrapper]');
    const draw = () => paint(canvas, element, pageWidthPoints);
    const drawStrength = (event: Event) => paint(canvas, element, pageWidthPoints, (event as CustomEvent<number>).detail);
    draw();
    page?.addEventListener('page-painted', draw);
    canvas.addEventListener(STRENGTH, drawStrength);
    return () => {
      page?.removeEventListener('page-painted', draw);
      canvas.removeEventListener(STRENGTH, drawStrength);
    };
  }, [id, left, top, width, height, strength, points, roundEnds, pageWidthPoints]);

  return (
    <div className={`${styles.surface}${points ? '' : ` ${styles.box}`}`} style={roundEnds && brushLook(roundEnds)}>
      <canvas ref={ref} className={styles.paint} data-blur-surface aria-hidden="true" />
    </div>
  );
}
