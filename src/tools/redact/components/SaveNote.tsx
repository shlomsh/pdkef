import { createPortal } from 'preact/compat';
import { useRef } from 'preact/hooks';
import { X } from 'lucide-preact';
import useCoarsePointer from '#editor-ui/hooks/useCoarsePointer.ts';
import type { SaveAsk } from '../hooks/useSaveAsk.ts';
import useOverlayHost from '../hooks/useOverlayHost.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import noteStyles from './PlacesNote.module.css';
import styles from './SaveNote.module.css';

/**
 * PDK-186: the question before a save, in the look of the note beside a box (PlacesNote): under the Download that was
 * pressed with a mouse, the same bar at the bottom of the screen on touch.
 */
export default function SaveNote({ ask: { text, at, help, anyway, close } }: { ask: SaveAsk }) {
  const t = useRedactMessages();
  const host = useOverlayHost();
  const dock = useCoarsePointer() ? host : null;
  // Closed, the keyboard is back at the Download it came from.
  const opener = useRef(document.activeElement);
  const note = (
    <div className={`${noteStyles.note} ${dock ? noteStyles.docked : at === 'toolbar' ? styles.toolbar : styles.page}`} role="group" aria-label={text} data-redact-save-ask={at}>
      <div className={noteStyles.head}><span className={noteStyles.text}>{text}</span></div>
      <span className={noteStyles.actions}>
        {help && <button type="button" className={`${noteStyles.action} ${noteStyles.primary}`} onClick={help.press} data-redact-ask="help">{help.label}</button>}
        <button type="button" className={noteStyles.action} onClick={anyway.press} data-redact-ask="anyway">{anyway.label}</button>
      </span>
      <button
        type="button" className={noteStyles.close} title={t.places.close} aria-label={t.places.close} data-redact-ask="close"
        onClick={() => {
          close();
          if (opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
        }}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
  return dock ? createPortal(note, dock) : note;
}
