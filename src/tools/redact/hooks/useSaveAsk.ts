import { useEffect, useRef } from 'preact/hooks';
import { letGoIds } from '../lib/checkHold.ts';
import { heldAskView, stillInText, type SaveAsking } from '../lib/saveAsk.ts';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { PlacesLeft } from './usePlacesLeft.ts';
import type { RedactDetails } from './useRedactDetails.ts';
import type useRedactExport from './useRedactExport.ts';
import type { RedactFinishState } from './useRedactFinish.ts';

interface AskButton {
  label: string;
  press: () => void;
}

/** The one question before a save goes ahead: where the words still are, what helps, and the way on. */
export interface SaveAsk {
  text: string;
  /** Which of the two Download rows it hangs under. */
  at: SaveAsking['at'];
  /** Show me, or what takes the words out; null where nothing here can. */
  help: AskButton | null;
  anyway: AskButton;
  close: () => void;
}

/**
 * PDK-186: a save pressed with places nobody has decided on asks once, before anything is made; going ahead decides on
 * them all. A copy the check stopped over words nobody sees asks the same way. Closing the question saves nothing. The
 * status line is emptied when it goes, so the same question is read out when it is asked again.
 */
export default function useSaveAsk({ state, dispatch, setAnnouncement, left, exp, finish, details: { held, fixHeld } }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  left: PlacesLeft | null;
  exp: Pick<ReturnType<typeof useRedactExport>, 'answerHold'>;
  finish: Pick<RedactFinishState, 'followFix'>;
  details: Pick<RedactDetails, 'held' | 'fixHeld'>;
}) {
  const t = useRedactMessages();
  const { asking } = state;
  const goOn = useRef(() => {});
  /** The row the last save was pressed in, so a copy stopped by the check asks there. */
  const pressedAt = useRef<SaveAsking['at']>('page');

  /** Each control's save as of the latest render: the name can be changed while the question is open. */
  const latest = useRef(new Map<string, unknown>());

  /** The save as it is pressed, or the question first. */
  const first = <A extends unknown[]>(asked: SaveAsking, save: (...args: A) => void) => {
    const control = `${asked.at} ${asked.action}`;
    latest.current.set(control, save);
    return (...args: A) => {
      pressedAt.current = asked.at;
      if (!left) { save(...args); return; }
      goOn.current = () => (latest.current.get(control) as typeof save)(...args);
      dispatch({ type: 'SAVE_ASKED', asking: asked });
    };
  };

  const aboutLeft = (): SaveAsk | null => asking && left && {
    text: stillInText(left.count, t),
    at: asking.at,
    help: { label: t.places.showMe, press: left.show },
    anyway: {
      label: t.hold.anyway[asking.action],
      press: () => { dispatch({ type: 'PLACES_LET_GO', ids: left.ids }); goOn.current(); },
    },
    close: () => dispatch({ type: 'SAVE_ASK_CLOSED' }),
  };

  const aboutHeld = (): SaveAsk | null => {
    if (!held || held.wrong) return null;
    const { text, help } = heldAskView(held.outcome, held.fix.counts, t);
    return {
      text,
      at: pressedAt.current,
      help: help === null ? null : {
        label: help,
        press: () => { finish.followFix(); exp.answerHold({ kind: 'fix', result: fixHeld(held.action) }); },
      },
      anyway: {
        label: t.hold.anyway[held.action],
        press: () => { dispatch({ type: 'PLACES_LET_GO', ids: letGoIds(held.outcome) }); exp.answerHold({ kind: 'anyway' }); },
      },
      close: () => exp.answerHold({ kind: 'stale' }),
    };
  };

  const ask = aboutLeft() ?? aboutHeld();
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (ask) setAnnouncement(said.current = `${ask.text}.`);
    else if (said.current === state.view.announcement) setAnnouncement('');
  }, [ask?.text]);
  return { ask, first };
}

export type SaveAskState = ReturnType<typeof useSaveAsk>;
