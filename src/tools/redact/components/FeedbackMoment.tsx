import { useEffect, useRef, useState } from 'preact/hooks';
import { mayInvite } from '#lib/telemetry/feedbackReport.ts';
import FeedbackInvite from '#shell/feedback/FeedbackInvite.tsx';
import { useTaken } from '#shell/RatingPrompt.tsx';

/** A real try, not one stray mark taken back. */
const TRIED_MS = 30_000;
/** Long enough with nothing on the page that the person is not just starting over. */
const EMPTY_MS = 5_000;
/** A phone cannot say someone is leaving, only that they were gone: a glance at a message is shorter. */
const AWAY_MS = 60_000;

/**
 * Invites a few words when a person gave up (PDK-299), noticed on the page only; it sends nothing. Undo or an empty page
 * is never enough: they worked for half a minute, took off everything they had marked, and then leave. Leaving is the
 * mouse going out through the top of the window, where the tabs are, or a phone's tab left for a minute and opened again.
 * At most once in 14 days, and never after a download or share, where the rating asks.
 */
export default function FeedbackMoment({ file, marks, busy }: {
  /** Another document starts over, so choosing a new file never reads as taking marks off. */
  file: unknown;
  marks: number;
  /** A save or a question is on screen. */
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const taken = useTaken() !== null;
  const tried = useRef<{ file: unknown; since: number } | null>(null);
  if (marks > 0 && tried.current?.file !== file) tried.current = { file, since: Date.now() };
  const gaveUp = marks === 0 && tried.current?.file === file && !taken && !busy;

  useEffect(() => {
    if (!gaveUp || !tried.current) return undefined;
    const { since } = tried.current;
    const emptySince = Date.now();
    const leaving = () => {
      const now = Date.now();
      if (emptySince - since >= TRIED_MS && now - emptySince >= EMPTY_MS && mayInvite()) setOpen(true);
    };
    const listening = new AbortController();
    const { signal } = listening;
    document.addEventListener('mouseout', (event) => { if (!event.relatedTarget && event.clientY <= 0) leaving(); }, { signal });
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= AWAY_MS) leaving();
    }, { signal });
    return () => listening.abort();
  }, [gaveUp, file]);

  return open ? <FeedbackInvite tool="redact" moment="leaving" onClose={() => setOpen(false)} /> : null;
}
