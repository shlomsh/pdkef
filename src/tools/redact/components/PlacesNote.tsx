import { createPortal } from 'preact/compat';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { X } from 'lucide-preact';
import useCoarsePointer from '#editor-ui/hooks/useCoarsePointer.ts';
import useNoteTravel from '../hooks/useNoteTravel.ts';
import useOverlayHost from '../hooks/useOverlayHost.ts';
import type { MarkedPlace, PlacesNoteState } from '../hooks/usePlaces.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import PeekButton from './PeekButton.tsx';
import styles from './PlacesNote.module.css';

/** The same button covers the next place, which the second click of a double one has not seen. A press later than this has. */
const DOUBLE_CLICK_MS = 300;

/**
 * PDK-227: the note under a box just drawn: where else the same words are, and the way through them. One element for
 * the whole way round, so the buttons stay by the pointer while the document moves (useNoteTravel). The selected box's own
 * controls are in it too, on a line of their own; on touch it is one bar at the bottom of the screen, where Highlight's notes open.
 */
export default function PlacesNote({ note, peek, getPageWrapper, controlsRef }: {
  note: PlacesNoteState;
  peek: { active: boolean; onChange: (on: boolean) => void };
  getPageWrapper: (pageIndex: number) => HTMLElement | null;
  /** Told the note's place for the selected box's controls (RedactBoxBar's BoxControlsSlot). */
  controlsRef: (slot: HTMLElement | null) => void;
}) {
  const t = useRedactMessages();
  const host = useOverlayHost();
  const dock = useCoarsePointer() ? host : null;
  const ref = useNoteTravel(note, getPageWrapper, dock);

  // A pressed button is often gone from the next set; the keyboard carries on from the new first one.
  const pressed = useRef(false);
  const lastRun = useRef<{ id: string; at: number } | null>(null);
  useLayoutEffect(() => {
    if (pressed.current && !ref.current?.contains(document.activeElement)) ref.current?.querySelector<HTMLElement>('[data-places-action]')?.focus({ preventScroll: true });
    pressed.current = false;
  }, [note.text, note.stop]);
  // Called up from a Download's question (SaveNote), which is gone by now: the keyboard carries on here.
  useLayoutEffect(() => {
    if (note.summons) ref.current?.querySelector<HTMLElement>('[data-places-action]')?.focus({ preventScroll: true });
  }, [note.summons]);

  const bar = (
    <div ref={ref} className={dock ? `${styles.note} ${styles.docked}` : styles.note} role="group" aria-label={t.places.groupLabel} data-redact-places data-editor-actions
      // Held down, Enter would press the button that takes the pressed one's place, and the next, to the end.
      onKeyDown={(e) => { if (e.key === 'Enter' && e.repeat) e.preventDefault(); }}
    >
      <div ref={controlsRef} className={styles.controls} />
      <div className={styles.head}><span className={styles.text} data-places-text>{note.text}</span></div>
      <span className={styles.actions}>
        {note.actions.map(({ id, label, primary }) => (id === 'peek' ? (
          <PeekButton key={id} className={styles.action} active={peek.active} onChange={peek.onChange} title={t.peekTitle} data-places-action={id}>{label}</PeekButton>
        ) : (
          <button
            key={id}
            type="button"
            className={`${styles.action}${primary ? ` ${styles.primary}` : ''}`}
            onClick={(e) => {
              // For the second click of a double one another button may already be in the first one's place.
              const last = lastRun.current;
              if (e.detail > 1 && last && (last.id !== id || (id === 'cover' && e.timeStamp - last.at < DOUBLE_CLICK_MS))) return;
              lastRun.current = { id, at: e.timeStamp };
              pressed.current = true;
              note.run(id);
            }}
            data-places-action={id}
          >
            {label}
          </button>
        )))}
      </span>
      {note.ending === 'close' && (
        <button type="button" className={styles.close} onClick={note.close} title={t.places.close} aria-label={t.places.close} data-places-close><X size={16} aria-hidden="true" /></button>
      )}
      {note.ending && note.ending !== 'close' && (
        <button type="button" className={`${styles.action} ${styles.ending}`} onClick={note.close} title={t.places.skipRestTitle} data-places-close>{note.ending.skips}</button>
      )}
    </div>
  );
  return dock ? createPortal(bar, dock) : bar;
}

/** The words the note is asking about, marked on their page until they are covered or gone. */
export function PlaceMark({ place }: { place: MarkedPlace }) {
  return (
    <>
      {place.going.map((box, i) => (
        <div
          key={`going-${i}`}
          className={styles.going}
          style={{ left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }}
          data-redact-place-going
          aria-hidden="true"
        />
      ))}
      {place.boxes.map((box, i) => (
        <div
          key={i}
          className={styles.mark}
          style={{ left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }}
          data-redact-place-mark
          aria-hidden="true"
        />
      ))}
    </>
  );
}
