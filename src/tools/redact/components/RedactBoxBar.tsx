import { createContext, type ComponentChildren, type RefObject } from 'preact';
import { createPortal } from 'preact/compat';
import { useContext, useEffect, useRef } from 'preact/hooks';
import useOverlayHost from '../hooks/useOverlayHost.ts';
import styles from './RedactBoxBar.module.css';
import toolbarStyles from './RedactBoxToolbar.module.css';

/** The docked note's place for the selected box's controls (PDK-227): on a phone there is one bar at the bottom, not two. Null without one. */
export const BoxControlsSlot = createContext<HTMLElement | null>(null);

/**
 * The selected box's controls as a light pill fixed to the bottom of the
 * viewport (portalled to the overlay host: the fullscreen element, else the pseudo full screen workspace, else document.body). Mounted
 * only while the box is selected, so on mount it scrolls the box minimally
 * into view if the bar would cover its bottom edge.
 */
export default function RedactBoxBar({ boxRef, children }: {
  boxRef: RefObject<HTMLElement>;
  children: ComponentChildren;
}) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const host = useOverlayHost();
  const slot = useContext(BoxControlsSlot);
  useEffect(() => {
    const bar = barRef.current;
    const box = boxRef.current;
    // In the note's bar the words are brought clear of it already (useNoteTravel).
    if (!bar || !box || slot) return;
    const barTop = bar.getBoundingClientRect().top;
    if (box.getBoundingClientRect().bottom > barTop - 8) {
      const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
      box.style.scrollMarginBottom = `${viewportHeight - barTop + 8}px`;
      box.scrollIntoView?.({ block: 'nearest' });
      box.style.scrollMarginBottom = '';
    }
  }, []);
  return createPortal(
    <div
      ref={barRef}
      className={slot ? styles.inNote : `${toolbarStyles.pill} ${styles.bar}`}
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
