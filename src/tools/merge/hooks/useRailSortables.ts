import { useEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';
import Sortable from 'sortablejs';
import railStyles from '../components/MergeRail.module.css';
import docStyles from '../components/MergeDocument.module.css';
import { RAIL_ANIMATION_MS, TOUCH_HOLD_DELAY_MS, TOUCH_START_THRESHOLD_PX } from '../lib/sortableOptions.ts';

interface Options {
  /** The desktop rail's file list. */
  listRef: RefObject<HTMLUListElement>;
  /** The phone chip row: a second, independent list over the same files. */
  chipListRef: RefObject<HTMLUListElement>;
  hasFiles: boolean;
  canReorderFiles: boolean;
  onReorder: (oldIndex: number, newIndex: number) => void;
}

const EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * Whole-file drag-to-reorder, in the rail and in the phone chip row.
 * SortableJS owns the DOM order during a drag; on drop the final order is
 * read back through `onReorder`, which commits it once (golden rule).
 */
export function useRailSortables({ listRef, chipListRef, hasFiles, canReorderFiles, onReorder }: Options) {
  const sortableRef = useRef<Sortable | null>(null);
  const chipSortableRef = useRef<Sortable | null>(null);

  useEffect(() => {
    if (!listRef.current) return undefined;
    sortableRef.current?.destroy();
    sortableRef.current = Sortable.create(listRef.current, {
      animation: RAIL_ANIMATION_MS,
      easing: EASING,
      handle: `.${railStyles.grip}`,
      ghostClass: railStyles['is-ghost'],
      chosenClass: railStyles['is-chosen'],
      dragClass: railStyles['is-dragging'],
      forceFallback: false,
      onEnd(evt: Sortable.SortableEvent) {
        if (evt.oldIndex == null || evt.newIndex == null) return;
        onReorder(evt.oldIndex, evt.newIndex);
      },
    });
    return () => {
      // Clear the ref: Sortable's destroy() nulls its element, so a second
      // destroy() on the same instance throws (a production report from
      // Firefox caught it).
      sortableRef.current?.destroy();
      sortableRef.current = null;
    };
  }, [hasFiles, onReorder]);

  // The phone chip row: the same whole-file reorder, but a short press-and-hold
  // (touch only) instead of a drag handle, since a chip has no grip of its
  // own - the whole chip is the handle. Give a finger enough movement before
  // cancelling the delayed pickup; the old 5px threshold made an ordinary
  // thumb drift turn into a click before Sortable could start.
  // MERGE-28: forceFallback, as in the page grid. In Sortable's native-drag
  // mode it overrides touchStartThreshold to 1 and floors it by the device
  // pixel ratio to 0, so any drift during the hold cancelled the pickup and
  // our threshold never applied. fallbackOnBody keeps the dragged chip out of
  // the row's horizontal scroller and fade mask, which would clip it.
  useEffect(() => {
    if (!chipListRef.current) return undefined;
    chipSortableRef.current?.destroy();
    chipSortableRef.current = Sortable.create(chipListRef.current, {
      animation: RAIL_ANIMATION_MS,
      easing: EASING,
      // A folded chip (past "+N more") is out of the flow and out of reach;
      // folded chips are always the last ones, so the indexes of the shown
      // chips are their indexes among all files.
      draggable: '[data-chip]:not([data-folded])',
      // The list takes no box of its own (`display: contents`, so its chips
      // wrap beside Add files), which leaves Sortable nothing to read the
      // direction from: the chips run along the line.
      direction: 'horizontal',
      delay: TOUCH_HOLD_DELAY_MS,
      delayOnTouchOnly: true,
      touchStartThreshold: TOUCH_START_THRESHOLD_PX,
      forceFallback: true,
      fallbackOnBody: true,
      fallbackTolerance: 4,
      ghostClass: docStyles['chip-is-ghost'],
      chosenClass: docStyles['chip-is-chosen'],
      dragClass: docStyles['chip-is-dragging'],
      // A press on a chip's remove button never starts a drag, and its click
      // still fires.
      filter: '[data-chip-remove]',
      preventOnFilter: false,
      onEnd(evt: Sortable.SortableEvent) {
        if (evt.oldIndex == null || evt.newIndex == null) return;
        onReorder(evt.oldIndex, evt.newIndex);
      },
    });
    return () => {
      chipSortableRef.current?.destroy();
      chipSortableRef.current = null;
    };
  }, [hasFiles, onReorder]);

  // Whole-file reorder remains available after individual pages have crossed
  // file boundaries. Dropping a file deliberately regroups its pages (the
  // same recovery behaviour as choosing a file sort order or Reset order).
  useEffect(() => {
    sortableRef.current?.option('disabled', !canReorderFiles);
    chipSortableRef.current?.option('disabled', !canReorderFiles);
  }, [canReorderFiles]);
}
