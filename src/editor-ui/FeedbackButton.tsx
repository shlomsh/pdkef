import { useState } from 'preact/hooks';
import { Bug } from 'lucide-preact';
import type { ToolId } from '#lib/app/toolIds.ts';
import FeedbackDialog from '#shell/feedback/FeedbackDialog.tsx';
import type { FeedbackGuide } from '#shell/feedback/FeedbackForm.tsx';
import { feedbackWords } from '#shell/feedback/feedbackMessages.ts';
import styles from './FeedbackButton.module.css';

/** An editor's way to the private feedback form (PDK-299), at the end of its file line. Pressing it sends nothing. */
export default function FeedbackButton({ tool, guide }: { tool: ToolId; guide?: FeedbackGuide }) {
  const [open, setOpen] = useState(false);
  const t = feedbackWords();
  return (
    <>
      <button type="button" className={styles.feedback} onClick={() => setOpen(true)} aria-label={t.button} title={t.buttonTitle} aria-haspopup="dialog" data-feedback-button>
        <Bug size={14} strokeWidth={2.2} aria-hidden="true" />
      </button>
      {open && <FeedbackDialog tool={tool} moment="button" guide={guide} onClose={() => setOpen(false)} />}
    </>
  );
}
