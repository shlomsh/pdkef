import { useLayoutEffect, useState } from 'preact/hooks';
import { toolIdForPath } from '#lib/app/toolPath.ts';
import { mayInvite } from '#lib/telemetry/feedbackReport.ts';
import FeedbackDialog from './FeedbackDialog.tsx';
import FeedbackInvite from './FeedbackInvite.tsx';
import { feedbackWords } from './feedbackMessages.ts';
import styles from './Feedback.module.css';

/** When the tool's own job first failed on this page. Once can be bad luck; a later try failing too says the person is stuck. */
let firstFailedAt: number | null = null;
/** A card drawn again for the same failure comes at once; a second try takes longer. */
const SECOND_TRY_MS = 2000;
/** The same failure drawn elsewhere (Scan's phone and table layouts swap): one card goes and the other comes in one update. */
let moved = false;
/** @testSeam */
export function resetErrorsForTests(): void {
  firstFailedAt = null;
}

/** The way to tell the team, inside a tool's error. When the job it is about (`job`: saving, building the file) fails a second time, the invitation opens by itself, at most once in 14 days. Nothing off a tool page. */
export default function FeedbackInError({ job }: { job: boolean }) {
  const [open, setOpen] = useState<'invite' | 'form' | null>(null);
  const tool = toolIdForPath(location.pathname);
  useLayoutEffect(() => {
    if (!tool || !job) return undefined;
    firstFailedAt ??= Date.now();
    if (!moved && Date.now() - firstFailedAt >= SECOND_TRY_MS && mayInvite()) setOpen('invite');
    return () => { moved = true; queueMicrotask(() => { moved = false; }); };
  }, []);
  if (!tool) return null;
  const t = feedbackWords();
  const Window = open === 'form' ? FeedbackDialog : FeedbackInvite;
  return (
    <span class={styles.inErrorRow}>
      {t.errorLead}{' '}
      <button type="button" class={styles.inError} onClick={() => setOpen('form')}>{t.errorOpen}</button>
      {open && <Window tool={tool} moment="error" onClose={() => setOpen(null)} />}
    </span>
  );
}
