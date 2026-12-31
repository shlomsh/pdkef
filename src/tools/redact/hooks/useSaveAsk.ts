import { useEffect, useRef, useState } from 'preact/hooks';
import { letGoIds, undecided, type Uncounted } from '../lib/checkHold.ts';
import { heldAskView, stillInText, type SaveAsking } from '../lib/saveAsk.ts';
import { copyOf } from '../lib/saveStep.ts';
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

/** Where the words still are, and what helps: a note beside a saved file, or the one question before a copy goes to the next tool. */
export interface SaveAsk {
  text: string;
  /** Which of the two Download rows it hangs under. */
  at: SaveAsking['at'];
  /** Show me, or what takes the words out; null where nothing here can. */
  help: AskButton | null;
  /** Takes out what only the check found, where Show me leads to the rest. */
  fix?: AskButton | null;
  /** The way on; null once the file is saved, when there is nothing to go on with. */
  anyway: AskButton | null;
  close: () => void;
}

/**
 * PDK-186, changed by Shlomi on 2026-12-31: Download and Share never wait for an answer. The file is saved, and a note
 * beside it says where else the words are. Only a copy going to the next tool asks first, because the page is left with
 * it: going ahead decides on all the places, and closing the question makes nothing. The status line is emptied when it
 * goes, so the same words are read out when they are said again.
 */
export default function useSaveAsk({ state, dispatch, setAnnouncement, left, leftNow, uncounted, exp, finish, details: { held, fixHeld, wordsInSaved, fixSaved } }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  left: PlacesLeft | null;
  /** The same with the marks as they are this moment, for the press of a save. */
  leftNow: () => PlacesLeft | null;
  uncounted: Uncounted;
  exp: Pick<ReturnType<typeof useRedactExport>, 'answerHold'>;
  finish: Pick<RedactFinishState, 'followFix'>;
  details: Pick<RedactDetails, 'held' | 'fixHeld' | 'wordsInSaved' | 'fixSaved'>;
}) {
  const t = useRedactMessages();
  const { asking } = state;
  const goOn = useRef(() => {});
  /** The last save that was pressed, so what is said about its copy is said there. */
  const pressed = useRef<SaveAsking>({ action: 'download', at: 'page' });
  /** The saved copy whose note was closed, and the one that had a note at all. */
  const [closedFor, setClosedFor] = useState<Blob | null>(null);
  const toldFor = useRef<Blob | null>(null);

  /** Each control's save as of the latest render: the name can be changed while the question is open. */
  const latest = useRef(new Map<string, unknown>());

  /** The save as it is pressed, or the question first. */
  const first = <A extends unknown[]>(asked: SaveAsking, save: (...args: A) => void) => {
    const control = `${asked.at} ${asked.to ?? asked.action}`;
    latest.current.set(control, save);
    return (...args: A) => {
      // Only a save that goes on is the last one: a question that is closed leaves the note there was.
      const go = () => {
        pressed.current = asked;
        setClosedFor(null);
        (latest.current.get(control) as typeof save)(...args);
      };
      if (asked.action !== 'handoff' || !leftNow()) { go(); return; }
      goOn.current = go;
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
      at: pressed.current.at,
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

  const aboutSaved = (): SaveAsk | null => {
    const copy = copyOf(state.save);
    const { action, at } = pressed.current;
    if (state.save.at !== 'saved' || state.save.waitsFor || copy === null || copy.blob === closedFor || action === 'handoff') return null;
    // With no words read in time the check looked everywhere, so it has these places too.
    const seen = uncounted === 'all' ? null : left;
    const close = () => setClosedFor(copy.blob);
    // A place on a page where nobody sees it can be one of those left, and the check speaks of it as well.
    const outcome = wordsInSaved && (seen ? undecided(wordsInSaved.outcome, [], seen.ids) : wordsInSaved.outcome);
    const found = outcome?.results.some(({ findings }) => findings.length > 0) ? heldAskView(outcome, wordsInSaved!.fix, t) : null;
    if (!seen && !found) return null;
    toldFor.current = copy.blob;
    const fix = found?.help ? { label: found.help, press: () => { finish.followFix(); void fixSaved(action); /* reason: the export catches and reports its own failure */ } } : null;
    if (!seen) return { text: found!.text, at, anyway: null, close, help: fix };
    return {
      text: [stillInText(seen.count, t), found?.text].filter(Boolean).join('. '), at, anyway: null, close, fix,
      help: { label: t.places.showMe, press: () => { close(); seen.show(); } },
    };
  };

  const saved = aboutSaved();
  const ask = aboutLeft() ?? aboutHeld() ?? saved;
  const said = useRef<string | null>(null);
  useEffect(() => {
    const { announcement } = state.view;
    // Beside a saved file it comes after what was said about the save, which the person still needs to hear.
    if (ask) setAnnouncement(said.current = `${ask === saved && announcement && announcement !== said.current ? `${announcement} ` : ''}${ask.text}.`);
    else if (said.current === announcement) setAnnouncement('');
  }, [ask?.text, ask?.anyway === null]);

  // On touch the note, a selected box's controls and the note about the places share the bottom of the screen: it comes
  // to a clear one, and goes when the person picks up something else.
  const { selectedBoxId } = state.selection;
  const wasUp = useRef(false);
  useEffect(() => {
    const isUp = saved !== null;
    const came = isUp && !wasUp.current;
    wasUp.current = isUp;
    if (!isUp || (selectedBoxId === null && state.places === null)) return;
    if (!came) { saved.close(); return; }
    dispatch({ type: 'SELECTION_CLEARED' });
    dispatch({ type: 'PLACES_CLOSED' });
  }, [saved !== null, selectedBoxId, state.places !== null]);
  const copy = copyOf(state.save);
  /** Whoever was told that words are left has something to go back to, so nothing else is asked about that copy. */
  return { ask, first, told: copy !== null && toldFor.current === copy.blob };
}

export type SaveAskState = ReturnType<typeof useSaveAsk>;
