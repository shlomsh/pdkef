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
 * PDK-186: the words still elsewhere, beside the file that was saved or before one goes to the next tool, in the look of
 * the note beside a box (PlacesNote): under the Download that was pressed with a mouse, as a row of the Saved message
 * when that shows, and the same bar at the bottom of the screen on touch.
 */
export default function SaveNote({ ask: { text, at, help, fix, anyway, close }, inStrip = false }: { ask: SaveAsk; /** A row of the Saved message under the toolbar, which is showing. */ inStrip?: boolean }) {
  const t = useRedactMessages();
  const host = useOverlayHost();
  const dock = useCoarsePointer() ? host : null;
  const opener = useRef(document.activeElement);
  /** Answered, the keyboard is back at the button it came from. One in a menu, or off while the copy was made, has let go of it by then: Download has it instead. */
  const answer = (press: () => void) => () => {
    press();
    const isThere = opener.current?.isConnected && opener.current !== document.body;
    const back = isThere ? opener.current : document.querySelector(`[data-export-download="${at}"]`);
    if (back instanceof HTMLElement) back.focus({ preventScroll: true });
  };
  const note = (
    <div className={`${noteStyles.note} ${dock ? noteStyles.docked : at === 'toolbar' && !inStrip ? styles.toolbar : styles.page}`} role="group" aria-label={text} data-redact-save-ask={at}>
      <div className={noteStyles.head}><span className={noteStyles.text}>{text}</span></div>
      <span className={noteStyles.actions}>
        {help && <button type="button" className={`${noteStyles.action} ${noteStyles.primary}`} onClick={answer(help.press)} data-redact-ask="help">{help.label}</button>}
        {fix && <button type="button" className={noteStyles.action} onClick={answer(fix.press)} data-redact-ask="fix">{fix.label}</button>}
        {anyway && <button type="button" className={noteStyles.action} onClick={answer(anyway.press)} data-redact-ask="anyway">{anyway.label}</button>}
      </span>
      <button
        type="button" className={noteStyles.close} title={t.places.close} aria-label={t.places.close} data-redact-ask="close"
        onClick={answer(close)}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
  return dock ? createPortal(note, dock) : note;
}
