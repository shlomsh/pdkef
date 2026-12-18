import { useCallback, useEffect, useRef } from 'preact/hooks';
import { revealScroll } from '../lib/revealPage.ts';

/* MERGE-24: a rail row and the pages of the same file light up together.
   Pure attribute toggling on the layout root, driven by delegated hover and
   focus events - no pointermove, no Preact state. The page CSS reads
   `data-linking="row" | "page"` on the root and `data-linked` on every
   element that carries the hovered file's `data-file-id`.

   On a touch screen (Shlomi, 2026-12-17) the same link comes by touch: a tap
   on a file chip lights that file (`row`) until a second tap or a touch
   anywhere else, and a held page (the grid's long press sets `data-selected`)
   lights its chip and sibling pages (`hold`) while it stays held. The tap
   also brings the file's first page into view under the pinned rows. */

export type LinkKind = 'row' | 'page' | 'hold';

/** A rail row carries `data-link-row`; anything else with a file id is a page. */
export function linkKind(source: Element): LinkKind {
  return source.hasAttribute('data-link-row') ? 'row' : 'page';
}

function matches(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia(query).matches;
}

function sourceOf(root: HTMLElement, target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const source = target.closest<HTMLElement>('[data-file-id]');
  return source && root.contains(source) ? source : null;
}

const CAPTION_PX = 32;

/** Scrolls the file's first page in the grid up under whatever is pinned
 *  (`data-sticky-top`), the caption above it in view too. */
function revealFirstPage(root: HTMLElement, id: string): void {
  const page = root.querySelector<HTMLElement>(`[data-page-grid] [data-file-id="${CSS.escape(id)}"]`);
  if (!page || typeof window.scrollBy !== 'function') return;
  const pinnedBottom = Math.max(0, ...Array.from(root.querySelectorAll('[data-sticky-top]'), (el) => el.getBoundingClientRect().bottom));
  const box = page.getBoundingClientRect();
  const by = revealScroll(box, { pinnedBottom, viewportHeight: window.innerHeight, caption: CAPTION_PX });
  if (by === 0) return;
  window.scrollBy({ top: by, behavior: matches('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth' });
}

function clearLinks(root: HTMLElement): void {
  delete root.dataset.linking;
  root.querySelectorAll('[data-linked]').forEach((el) => el.removeAttribute('data-linked'));
}

function applyLinks(root: HTMLElement, source: HTMLElement, kind: LinkKind = linkKind(source)): void {
  clearLinks(root);
  root.dataset.linking = kind;
  const id = source.getAttribute('data-file-id') ?? '';
  root.querySelectorAll(`[data-file-id="${CSS.escape(id)}"]`).forEach((el) => el.setAttribute('data-linked', ''));
}

/** `root` is the layout element held in state (a callback ref), so the
 *  listeners attach whenever the workspace appears and detach when it goes. */
export function useLinkedHighlight(root: HTMLElement | null): void {
  useEffect(() => {
    if (!root) return;

    const blocked = () => document.documentElement.hasAttribute('data-page-dragging');

    let current: HTMLElement | null = null;
    // A chip a tap lit on a touch screen: it outlives the finger lifting.
    let pinned: HTMLElement | null = null;
    const touchScreen = () => matches('(hover: none)');

    // Keyboard focus only: a tap focuses too, and must not link on a phone.
    const keyboardFocus = (target: EventTarget | null) => {
      try {
        return target instanceof Element ? target.matches(':focus-visible') : false;
      } catch { // expected: an engine without :focus-visible throws on the selector
        return true;
      }
    };

    const enter = (event: Event, isPointer: boolean) => {
      // A removed source sends no pointerout/focusout, so its link would stick.
      if (current && !current.isConnected) { clearLinks(root); current = null; pinned = null; }
      const source = sourceOf(root, event.target);
      if (!source) {
        // Events off every file never end a light a touch lit (a tapped chip, a
        // held page): the first Download ready takes focus by itself mid-touch.
        if (!pinned && root.dataset.linking !== 'hold') { clearLinks(root); current = null; }
        return;
      }
      if (blocked()) return;
      if (isPointer) {
        const type = (event as PointerEvent).pointerType;
        if ((type !== 'mouse' && type !== 'pen') || matches('(hover: none)')) return;
      } else if (!keyboardFocus(event.target)) return;
      applyLinks(root, source);
      current = source; pinned = null;
    };
    const leave = (event: Event) => {
      // A finger lifting off a tapped chip leaves it; the light stays.
      if (pinned && event.type === 'pointerout') return;
      const source = sourceOf(root, event.target);
      if (!source) return;
      const next = (event as MouseEvent | FocusEvent).relatedTarget;
      if (next instanceof Node && source.contains(next)) return;
      const focused = document.activeElement;
      // On focusout the leaving element may still be the active one.
      const held = event.type !== 'focusout' && focused instanceof Element ? sourceOf(root, focused) : null;
      if (held && keyboardFocus(focused)) { applyLinks(root, held); current = held; return; }
      clearLinks(root);
      current = null;
    };

    const onClick = (event: Event) => {
      if (!touchScreen() || blocked() || !(event.target instanceof Element)) return;
      if (event.target.closest('button, a')) return;
      const chip = event.target.closest<HTMLElement>('[data-chip][data-file-id]');
      if (!chip || !root.contains(chip)) return;
      if (pinned === chip && root.dataset.linking) {
        clearLinks(root); pinned = null; current = null;
        return;
      }
      applyLinks(root, chip);
      pinned = chip; current = chip;
      revealFirstPage(root, chip.getAttribute('data-file-id') ?? '');
    };
    const onDown = (event: Event) => {
      if (!pinned || !(event.target instanceof Element) || event.target.closest('[data-chip]')) return;
      clearLinks(root); pinned = null; current = null;
    };
    // The grid's long press marks the held page with `data-selected`; that
    // attribute is the grid's public state, so the link follows it.
    const held = new MutationObserver(() => {
      const page = root.querySelector<HTMLElement>('[data-selected][data-file-id]');
      if (page) {
        applyLinks(root, page, 'hold');
        pinned = null; current = page;
      } else if (root.dataset.linking === 'hold') {
        clearLinks(root); current = null;
      }
    });
    held.observe(root, { subtree: true, attributes: true, attributeFilter: ['data-selected'] });

    const onOver = (e: Event) => enter(e, true);
    const onIn = (e: Event) => enter(e, false);
    root.addEventListener('pointerover', onOver);
    root.addEventListener('focusin', onIn);
    root.addEventListener('pointerout', leave);
    root.addEventListener('focusout', leave);
    root.addEventListener('click', onClick);
    root.addEventListener('pointerdown', onDown);
    return () => {
      held.disconnect();
      root.removeEventListener('click', onClick);
      root.removeEventListener('pointerdown', onDown);
      root.removeEventListener('pointerover', onOver);
      root.removeEventListener('focusin', onIn);
      root.removeEventListener('pointerout', leave);
      root.removeEventListener('focusout', leave);
      clearLinks(root);
    };
  }, [root]);
}

const MOMENT_MS = 2000;

/** The download moment: `data-merge-moment` on the root for 2s. Returns the trigger. */
export function useMergeMoment(root: HTMLElement | null): () => void {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    root?.removeAttribute('data-merge-moment');
  }, [root]);

  return useCallback(() => {
    if (!root || matches('(prefers-reduced-motion: reduce)')) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    root.setAttribute('data-merge-moment', '');
    timerRef.current = setTimeout(() => {
      root.removeAttribute('data-merge-moment');
      timerRef.current = null;
    }, MOMENT_MS);
  }, [root]);
}
