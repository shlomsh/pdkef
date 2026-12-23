import { useLayoutEffect, useRef } from 'preact/hooks';
import type { FindMatch } from '../lib/find/types.ts';
import useNoteTravel from '../hooks/useNoteTravel.ts';
import type { PlacesNoteState } from '../hooks/usePlaces.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import PeekButton from './PeekButton.tsx';
import styles from './PlacesNote.module.css';

/**
 * PDK-227: the note under a box just drawn: where else the same words are, and the way through them. One element for
 * the whole way round, so the buttons stay under the pointer while the document moves (useNoteTravel).
 */
export default function PlacesNote({ note, peek, getPageWrapper }: {
  note: PlacesNoteState;
  peek: { active: boolean; onChange: (on: boolean) => void };
  getPageWrapper: (pageIndex: number) => HTMLElement | null;
}) {
  const t = useRedactMessages();
  const ref = useNoteTravel(note, getPageWrapper);

  // A pressed button is often gone from the next set; the keyboard carries on from the new first one.
  const pressed = useRef(false);
  useLayoutEffect(() => {
    if (pressed.current && !ref.current?.contains(document.activeElement)) ref.current?.querySelector('button')?.focus({ preventScroll: true });
    pressed.current = false;
  }, [note.text, note.stop]);

  return (
    <div ref={ref} className={styles.note} role="group" aria-label={t.places.groupLabel} data-redact-places data-editor-actions>
      <span className={styles.text}>{note.text}</span>
      <span className={styles.actions}>
        {note.actions.map(({ id, label, primary }) => (id === 'peek' ? (
          <PeekButton key={id} className={styles.action} active={peek.active} onChange={peek.onChange} title={t.peekTitle} data-places-action={id}>{label}</PeekButton>
        ) : (
          <button
            key={id}
            type="button"
            className={`${styles.action}${primary ? ` ${styles.primary}` : ''}`}
            onClick={(e) => {
              // The next set of buttons is already there for the second click of a double one.
              if (e.detail > 1) return;
              pressed.current = true;
              note.run(id);
            }}
            data-places-action={id}
          >
            {label}
          </button>
        )))}
      </span>
    </div>
  );
}

/** The words the note is asking about, marked on their page until a box hides them. */
export function PlaceMark({ place }: { place: FindMatch }) {
  return (
    <>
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
