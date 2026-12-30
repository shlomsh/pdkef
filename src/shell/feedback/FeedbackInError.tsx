import { useEffect, useState } from 'preact/hooks';
import { toolIdForPath } from '#lib/app/toolPath.ts';
import { mayInvite } from '#lib/telemetry/feedbackReport.ts';
import FeedbackDialog from './FeedbackDialog.tsx';
import FeedbackInvite from './FeedbackInvite.tsx';
import { feedbackWords } from './feedbackMessages.ts';
import styles from './Feedback.module.css';

/** When this page first showed an error. One can be bad luck; another, later on, says the person is stuck. */
let firstErrorAt: number | null = null;
/** Two cards for one failure come together; a second try takes longer. */
const SECOND_TRY_MS = 2000;
/** @testSeam */
export function resetErrorsForTests(): void {
  firstErrorAt = null;
}

/** The way to tell the team, inside a tool's error. From the second error on, the invitation opens by itself, at most once in 14 days. Nothing off a tool page. */
export default function FeedbackInError() {
  const [open, setOpen] = useState<'invite' | 'form' | null>(null);
  const tool = toolIdForPath(location.pathname);
  useEffect(() => {
    if (!tool) return;
    firstErrorAt ??= Date.now();
    if (Date.now() - firstErrorAt >= SECOND_TRY_MS && mayInvite()) setOpen('invite');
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
