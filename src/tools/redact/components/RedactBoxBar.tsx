import { createContext, type ComponentChildren, type RefObject } from 'preact';
import { createPortal } from 'preact/compat';
import { useContext, useEffect, useRef } from 'preact/hooks';
import useCoarsePointer from '#editor-ui/hooks/useCoarsePointer.ts';
import useOverlayHost from '../hooks/useOverlayHost.ts';
import styles from './RedactBoxBar.module.css';
import toolbarStyles from './RedactBoxToolbar.module.css';

/** The note's place for the selected box's controls (PDK-227): one menu with both, not one over the other. Null without a note. */
export const BoxControlsSlot = createContext<HTMLElement | null>(null);

/** Whether the controls are in a bar: the note's while there is one, else on touch their own. Otherwise they float by the box. */
export function useInBar(): boolean {
  const isCoarse = useCoarsePointer();
  return useContext(BoxControlsSlot) !== null || isCoarse;
}

/**
 * The selected box's controls: in the note while there is one, else, on touch, as a light pill fixed to the bottom of the
 * viewport (portalled to the overlay host: the fullscreen element, else the pseudo full screen workspace, else document.body). Mounted
 * only while the box is selected, so once shown it scrolls the box minimally
 * into view if the bar would cover its bottom edge.
 */
export default function RedactBoxBar({ boxRef, holdBack = false, children }: {
  boxRef: RefObject<HTMLElement>;
  /** Shown a moment later: the note may be about to take the controls in. */
  holdBack?: boolean;
  children: ComponentChildren;
}) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const host = useOverlayHost();
  const slot = useContext(BoxControlsSlot);
  useEffect(() => {
    const bar = barRef.current;
    const box = boxRef.current;
    // In the note's bar the words are brought clear of it already (useNoteTravel).
    // Held back, the note may still take them in, and one move is enough.
    if (!bar || !box || slot || holdBack) return;
    const barTop = bar.getBoundingClientRect().top;
    if (box.getBoundingClientRect().bottom > barTop - 8) {
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      box.style.scrollMarginBottom = `${viewportHeight - barTop + 8}px`;
      box.scrollIntoView?.({ block: 'nearest' });
      box.style.scrollMarginBottom = '';
    }
  }, [holdBack]);
  // The bar is drawn elsewhere in the page: Tab goes from the box to its controls, and back, as if they were in it.
  useEffect(() => {
    const [box, first] = [boxRef.current, barRef.current?.querySelector<HTMLElement>('button, input')];
    if (!box || !first) return;
    const step = (from: HTMLElement, to: HTMLElement, back: boolean) => (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || e.shiftKey !== back || e.target !== from) return;
      e.preventDefault();
      to.focus();
    };
    const [onBox, onFirst] = [step(box, first, false), step(first, box, true)];
    box.addEventListener('keydown', onBox);
    first.addEventListener('keydown', onFirst);
    return () => { box.removeEventListener('keydown', onBox); first.removeEventListener('keydown', onFirst); };
  }, [slot]);
  return createPortal(
    <div
      ref={barRef}
      className={slot ? styles.inNote : `${toolbarStyles.pill} ${styles.bar}${holdBack ? ` ${toolbarStyles['hold-back']}` : ''}`}
      data-editor-actions
      data-redact-box-bar
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    slot ?? host,
  );
}
