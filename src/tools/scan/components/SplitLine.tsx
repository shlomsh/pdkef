import { useEffect, useRef } from 'preact/hooks';
import { startGesture, type GestureEvent } from '#lib/gestures/controller.ts';
import type { Spine } from '#lib/pageEnhance/spine.ts';
import type { SplitAxis } from '../state/scanWork.ts';
import styles from './SplitLine.module.css';

interface SplitLineProps {
  src: string;
  /** The photo's width over height: the frame takes this shape before the image decodes. */
  aspect?: number;
  spine: Spine;
  /** 'x': a line down the page, its ends on the top and bottom edges. 'y': a line across it, its ends on the left and right edges (`top` is the left end's height). */
  axis?: SplitAxis;
  onCommit(spine: Spine): void;
  /** Already localized. */
  labels: { group: string; top: string; bottom: string };
}

type End = 'top' | 'bottom';
const ENDS: End[] = ['top', 'bottom'];
const STEP = 0.005;
const STEP_SHIFT = 0.02;
const MIN_AT = 0.02;
const MAX_AT = 0.98;

const pct = (v: number) => `${v * 100}%`;
const clamp = (at: number) => Math.min(MAX_AT, Math.max(MIN_AT, at));
/** The line with one end moved along its edge; the ends never leave the photo. @testSeam */
export const movedSpine = (spine: Spine, end: End, at: number): Spine => ({ ...spine, [end]: clamp(at) });

function clientPoint(event: GestureEvent) {
  return ('touches' in event ? (event.touches?.[0] ?? event.changedTouches?.[0]) : undefined) ?? (event as MouseEvent);
}

// The photo with one straight line and a handle at each end that moves only along its edge: sideways for a line down
// the page, up and down for one across it. Gesture golden
// rule: a drag moves the handle and the line through refs, and the final spine goes to onCommit once.
export default function SplitLine({ src, aspect, spine, axis = 'x', onCommit, labels }: SplitLineProps) {
  const across = axis === 'y';
  const frameRef = useRef<HTMLDivElement | null>(null);
  const handleRefs = useRef<(HTMLButtonElement | null)[]>([null, null]);
  const lineRef = useRef<SVGLineElement | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cancelRef.current?.(), []);

  const paint = (s: Spine) => {
    ENDS.forEach((end, i) => {
      const el = handleRefs.current[i];
      if (el) el.style[across ? 'top' : 'left'] = pct(s[end]);
    });
    lineRef.current?.setAttribute(across ? 'y1' : 'x1', String(s.top));
    lineRef.current?.setAttribute(across ? 'y2' : 'x2', String(s.bottom));
  };

  const handleStart = (end: End) => (event: GestureEvent) => {
    const frame = frameRef.current;
    if (!frame) return;
    if (event.cancelable) event.preventDefault();
    cancelRef.current?.();
    const rect = frame.getBoundingClientRect();
    const start = spine;
    cancelRef.current = startGesture<Spine>({
      computePatch: (moveEvent) => {
        if ('touches' in moveEvent && moveEvent.touches && moveEvent.cancelable) moveEvent.preventDefault();
        const size = across ? rect.height : rect.width;
        const point = clientPoint(moveEvent);
        return movedSpine(start, end, size ? ((across ? point.clientY - rect.top : point.clientX - rect.left) / size) : start[end]);
      },
      writeDOM: paint,
      commit: (patch) => {
        cancelRef.current = null;
        if (!patch) return;
        if (patch[end] !== start[end]) onCommit(patch);
        else paint(start);
      },
      cancel: () => {
        cancelRef.current = null;
        paint(start);
      },
    });
  };

  const handleKeyDown = (end: End) => (event: KeyboardEvent) => {
    const [less, more] = across ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
    const dir = event.key === less ? -1 : event.key === more ? 1 : 0;
    if (!dir) return;
    event.preventDefault();
    onCommit(movedSpine(spine, end, spine[end] + dir * (event.shiftKey ? STEP_SHIFT : STEP)));
  };

  return (
    <div
      class={styles['frame']}
      ref={frameRef}
      data-split-frame
      style={aspect ? { aspectRatio: String(aspect), width: `min(100%, calc(var(--scan-view-h, 62svh) * ${aspect}))` } : undefined}
    >
      <img class={styles['photo']} src={src} alt="" draggable={false} />
      <svg class={styles['overlay']} viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        <line
          ref={lineRef}
          class={styles['line']}
          x1={across ? '0' : spine.top}
          y1={across ? spine.top : '0'}
          x2={across ? '1' : spine.bottom}
          y2={across ? spine.bottom : '1'}
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <div role="group" aria-label={labels.group}>
        {ENDS.map((end, i) => (
          <button
            key={end}
            type="button"
            class={across ? `${styles['handle']} ${styles['across']}` : styles['handle']}
            ref={(el) => { handleRefs.current[i] = el; }}
            style={across ? { left: end === 'top' ? '0%' : '100%', top: pct(spine[end]) } : { left: pct(spine[end]), top: end === 'top' ? '0%' : '100%' }}
            aria-label={labels[end]}
            onMouseDown={handleStart(end)}
            onTouchStart={handleStart(end)}
            onKeyDown={handleKeyDown(end)}
          >
            <span class={styles['ring']} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}
