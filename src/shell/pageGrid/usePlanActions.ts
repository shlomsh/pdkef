import { useCallback, useEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';
import { movePlanEntry, rotateEntry, updateEntry, type PlanEntry } from '#lib/pages/pagePlan.ts';
import { type PageGridMessages } from '../shellMessages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';

interface PlanActionsOptions {
  gridRef: RefObject<HTMLUListElement>;
  plan: PlanEntry[];
  planRef: { readonly current: PlanEntry[] };
  onPlanChange: (update: (current: PlanEntry[]) => PlanEntry[]) => void;
  announce: (message: string) => void;
  t: PageGridMessages;
  reorderable: boolean;
  openPreview: (index: number) => void;
}

/* What a tap or a key does to the plan. */
export function usePlanActions({ gridRef, plan, planRef, onPlanChange, announce, t, reorderable, openPreview }: PlanActionsOptions) {
  const focusKey = useRef<string | null>(null);

  // Keep focus on the page that was just moved by keyboard, even though its
  // node changed position in the DOM.
  useEffect(() => {
    const key = focusKey.current;
    if (!key || !gridRef.current) return;
    // Used once: a later plan change (a field beside the grid, Undo) must not pull focus back.
    focusKey.current = null;
    // Keys are `${fileId}:${pageIndex}`, digits and a colon, safe inside quotes.
    const card = gridRef.current.querySelector<HTMLElement>(`[data-key="${key}"]`);
    if (card && document.activeElement !== card) card.focus({ preventScroll: false });
  }, [plan, gridRef]);

  const rotate = useCallback((key: string, position: number, delta: 90 | -90 = 90) => {
    onPlanChange((current) => rotateEntry(current, key, delta));
    recordAction('rotate');
    const before = planRef.current.find((p) => p.key === key)?.rotation ?? 0;
    announce(formatMessage(t.pageRotated, { number: position, degrees: (before + delta + 360) % 360 }));
  }, [onPlanChange, announce, t.pageRotated]);

  const toggleSkip = useCallback((key: string, position: number) => {
    const entry = planRef.current.find((p) => p.key === key);
    if (!entry) return;
    onPlanChange((current) => {
      const live = current.find((p) => p.key === key);
      return live ? updateEntry(current, key, { skipped: !live.skipped }) : current;
    });
    recordAction('hide_page');
    announce(formatMessage(entry.skipped ? t.pageIncluded : t.pageSkipped, { number: position }));
  }, [onPlanChange, announce, t.pageIncluded, t.pageSkipped]);

  const move = useCallback((index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= planRef.current.length) return;
    focusKey.current = planRef.current[index].key;
    onPlanChange((current) => movePlanEntry(current, index, target));
    recordAction('reorder');
    announce(formatMessage(t.pageMoved, { position: target + 1, total: planRef.current.length }));
  }, [onPlanChange, announce, t.pageMoved]);

  const onCardKeyDown = (event: KeyboardEvent, index: number, key: string) => {
    const rtl = typeof getComputedStyle === 'function' && getComputedStyle(event.currentTarget as HTMLElement).direction === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
    // Only the card's own keys: on a control inside its cluster a key is that control's.
    if (event.target !== event.currentTarget) return;
    if (reorderable && event.key === forward) {
      event.preventDefault();
      move(index, 1);
    } else if (reorderable && event.key === backward) {
      event.preventDefault();
      move(index, -1);
    } else if (event.key === 'r' || event.key === 'R') {
      event.preventDefault();
      rotate(key, index + 1);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      toggleSkip(key, index + 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      openPreview(index);
    }
  };

  return { rotate, toggleSkip, onCardKeyDown };
}
