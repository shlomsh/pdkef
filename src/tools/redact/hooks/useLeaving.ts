import { useEffect, useRef, useState } from 'preact/hooks';
import { acceptedSource } from '#lib/handoff/fileArrival.ts';
import useCoarsePointer from '#editor-ui/hooks/useCoarsePointer.ts';
import { claimAsk, mayAsk, type LeavingAnswer } from '../lib/leaving/leaving.ts';
import type { PlainAction } from '../lib/plainActions.ts';
import { sendWords } from '../lib/leaving/sendWords.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { RedactAction, RedactState } from '../state/redactState.ts';

/**
 * Nothing pressed, typed or scrolled for this long after the last mark went: the person is not about to draw another.
 * @testSeam
 */
export const QUIET_MS = 4000;
/** @testSeam */
export const THANKS_MS = 2500;
const BUSY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchmove'] as const;

type LeavingStep = 'question' | 'went_wrong' | 'feedback' | 'thanks';

/**
 * Asks someone who seems about to leave how it went: a while after the last mark was taken away, or with a mouse when it heads
 * out of the top of the page with marks made and no copy. Once per browser, never in the practice letter just opened, and never after a
 * copy was made in this visit. Picking a tool answers it as well: the person goes on, and it leaves. The toolbar's Feedback
 * opens the same box for words.
 */
export default function useLeaving({ state, dispatch, setAnnouncement }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
}) {
  const t = useRedactMessages().leaving;
  const coarse = useCoarsePointer();
  const [step, setStep] = useState<LeavingStep | null>(null);
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<'unclear' | 'failed' | null>(null);
  const { file } = state.document;
  const marks = state.edits.elements.length;
  const copied = useRef(false);
  if (state.save.at === 'saved') copied.current = true;
  const free = mayAsk(state) && !copied.current && step === null;
  const note = (did: PlainAction) => dispatch({ type: 'NOTED', did });

  /** What had the keyboard before the strip took it. */
  const opener = useRef<Element | null>(null);
  const giveBack = () => { if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus({ preventScroll: true }); };

  /** False when nobody would see it now: a file picker, a dialog or another window is in front. */
  const ask = (): boolean => {
    if (!document.hasFocus() || document.querySelector('dialog[open]')) return false;
    if (acceptedSource() === 'practice' || !claimAsk()) return true;
    opener.current = document.activeElement;
    setStep('question');
    setAnnouncement(t.title);
    note({ action: 'see_question' });
    return true;
  };

  /** The file whose last mark was taken away, until it has one again. */
  const emptied = useRef<File | null>(null);
  const had = useRef({ file, marks });
  useEffect(() => {
    const before = had.current;
    had.current = { file, marks };
    if (marks > 0 || before.file !== file) emptied.current = null;
    else if (before.marks > 0) emptied.current = file;
    if (!free || !emptied.current) return undefined;
    const listening = new AbortController();
    const wait = (): ReturnType<typeof setTimeout> => setTimeout(() => { if (!ask()) timer = wait(); }, QUIET_MS);
    let timer = wait();
    const again = () => { clearTimeout(timer); timer = wait(); };
    for (const type of BUSY_EVENTS) window.addEventListener(type, again, { capture: true, passive: true, signal: listening.signal });
    return () => { clearTimeout(timer); listening.abort(); };
  }, [file, marks, free]);

  const heading = free && marks > 0 && !coarse;
  useEffect(() => {
    if (!heading) return undefined;
    const page = document.documentElement;
    const out = (event: MouseEvent) => { if (event.clientY <= 0 && event.buttons === 0) ask(); };
    page.addEventListener('mouseleave', out);
    return () => page.removeEventListener('mouseleave', out);
  }, [heading]);

  useEffect(() => { setStep(null); setWords(''); setProblem(null); }, [file]);
  // Going on with the work, or a save, puts it away. Words being written stay.
  const goesOn = !mayAsk(state);
  useEffect(() => { if (goesOn) setStep((now) => (now === 'thanks' || words.trim() ? now : null)); }, [goesOn]);
  useEffect(() => {
    if (step !== 'thanks') return undefined;
    const timer = setTimeout(() => setStep(null), THANKS_MS);
    return () => clearTimeout(timer);
  }, [step]);

  const thank = () => { setStep('thanks'); setAnnouncement(t.thanks); giveBack(); };
  return {
    step,
    words,
    problem,
    write: (next: string) => { setWords(next); setProblem(null); },
    answer: (answer: LeavingAnswer) => {
      note({ action: 'answer_question', answer });
      if (answer === 'did_not_work') setStep('went_wrong');
      else thank();
    },
    send: () => {
      const sent = sendWords(words);
      if (sent !== 'sent') { setProblem(sent); return; }
      claimAsk(); // whoever wrote is not asked as well
      setWords('');
      thank();
    },
    openFeedback: () => { opener.current = document.activeElement; note({ action: 'open_feedback' }); setStep('feedback'); },
    close: () => {
      if (step === 'question') note({ action: 'close_question' });
      setStep(null);
      giveBack();
    },
  };
}

export type Leaving = ReturnType<typeof useLeaving>;
