import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'preact/hooks';
import { visibleChipCount } from '../lib/chipFold.ts';

const ROWS = 2;

/**
 * The phone chip row's fold (Shlomi, 2026-12-17): two rows of file chips at
 * most, then "+N more". Measures the rendered row after every render and lets
 * `visibleChipCount` decide; a folded chip stays in the DOM, out of the flow,
 * so its width can still be read. `orderKey` is the files' ids in order: once
 * the same files come back in a new order (a chip was dragged), an open row
 * folds again.
 */
export function useChipFold(fileIds: number[]): {
  flowRef: RefObject<HTMLDivElement>;
  /** How many chips are in view. */
  shown: number;
  /** Whether the row needs the "+N more" chip, open or not. */
  folds: boolean;
  expanded: boolean;
  toggle: () => void;
} {
  const flowRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [shown, setShown] = useState(fileIds.length);
  const [, relayout] = useReducer((n: number) => n + 1, 0);

  useLayoutEffect(() => {
    const flow = flowRef.current;
    if (!flow) return;
    const widthOf = (selector: string) => (flow.querySelector<HTMLElement>(selector)?.offsetWidth ?? 0);
    const chips = Array.from(flow.querySelectorAll<HTMLElement>('[data-chip]'), (chip) => chip.offsetWidth);
    const gap = parseFloat(getComputedStyle(flow).columnGap) || 0;
    const next = visibleChipCount({
      chips,
      more: widthOf('[data-chip-more]') || widthOf('[data-chip-add]'),
      after: [widthOf('[data-chip-add]'), widthOf('[data-chip-download]')].filter((w) => w > 0),
      width: flow.clientWidth,
      gap,
      rows: ROWS,
    });
    if (next !== shown) setShown(next);
  });

  useEffect(() => {
    const flow = flowRef.current;
    if (!flow || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => relayout(undefined));
    observer.observe(flow);
    return () => observer.disconnect();
  }, []);

  const order = fileIds.join(',');
  const set = [...fileIds].sort((a, b) => a - b).join(',');
  const last = useRef({ order, set });
  useEffect(() => {
    if (last.current.set === set && last.current.order !== order) setExpanded(false);
    last.current = { order, set };
  }, [order, set]);

  const fitting = Math.min(shown, fileIds.length);
  return {
    flowRef,
    shown: expanded ? fileIds.length : fitting,
    folds: fitting < fileIds.length,
    expanded,
    toggle: () => setExpanded((open) => !open),
  };
}
