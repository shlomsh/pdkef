import { useEffect, useRef, useState } from 'preact/hooks';
import { onAction } from '#lib/telemetry/actionTrail.ts';
import { mayInvite } from '#lib/telemetry/feedbackReport.ts';
import FeedbackInvite, { type InviteButton } from '#shell/feedback/FeedbackInvite.tsx';

/** Marks on the page for this long, in all: a real try, not a stray mark or two taken back. */
const TRIED_MS = 30_000;
/** Nothing added or taken off for this long, so the person is not in the middle of it. */
const SETTLED_MS = 5_000;
/** A phone cannot say someone is leaving, only that they were gone: a glance at a message is shorter. */
const AWAY_MS = 60_000;

const TAKEN: ReadonlySet<string> = new Set(['download', 'share', 'save_to_drive']);
/** The files the site offers to try the tool on (practiceOffers.ts), and copies of them. */
const PRACTICE = /PDkef practice/;

/**
 * Invites a few words when a person leaves without what they came for (PDK-299), noticed on the page only; opening
 * sends nothing. Undo or an empty page is never enough: they had marks on the page for half a minute, took no file, and then
 * leave. Leaving is the mouse going out through the top of the window, where the tabs are. On a phone it is the tab left
 * for a minute and opened again, and only with every mark taken off, since marks still on may be work to go on with.
 * At most once in 14 days, never once a file was taken on this visit (the tool was useful, and the rating asks there), and never for the practice file:
 * leaving that one, or replacing it with their own, is not giving up.
 */
export default function FeedbackMoment({ file, marks, busy, onTap }: {
  /** Another file starts the count over. */
  file: File | null;
  marks: number;
  /** A save or a question is on screen. */
  busy: boolean;
  /** Which button of the invitation was tapped. */
  onTap: (button: InviteButton) => void;
}) {
  const [open, setOpen] = useState(false);
  const [taken, setTaken] = useState(false);
  useEffect(() => onAction((name) => { if (TAKEN.has(name)) setTaken(true); }), []);

  const work = useRef({ file, markedMs: 0, changedAt: 0 });
  useEffect(() => {
    if (work.current.file !== file) work.current = { file, markedMs: 0, changedAt: 0 };
    const now = Date.now();
    work.current.changedAt = now;
    return () => { if (marks > 0) work.current.markedMs += Date.now() - now; };
  }, [marks, file]);

  const watching = file !== null && !PRACTICE.test(file.name) && !taken && !busy;
  const empty = marks === 0;
  useEffect(() => {
    if (!watching) return undefined;
    const leaving = () => {
      // Another window is up: never one on top of the other.
      if (document.querySelector('dialog[open]')) return;
      const { markedMs, changedAt } = work.current;
      const settled = Date.now() - changedAt;
      if (settled >= SETTLED_MS && markedMs + (empty ? 0 : settled) >= TRIED_MS && mayInvite()) setOpen(true);
    };
    const listening = new AbortController();
    const { signal } = listening;
    document.addEventListener('mouseout', (event) => { if (!event.relatedTarget && event.clientY <= 0) leaving(); }, { signal });
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (empty && matchMedia('(pointer: coarse)').matches && hiddenAt && Date.now() - hiddenAt >= AWAY_MS) leaving();
    }, { signal });
    return () => listening.abort();
  }, [watching, empty]);

  return open ? <FeedbackInvite tool="redact" moment="leaving" onTap={onTap} onClose={() => setOpen(false)} /> : null;
}
