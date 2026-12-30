import { useState } from 'preact/hooks';
import dialogStyles from '../Dialog.module.css';
import { feedbackDetails, sendFeedback } from '#lib/telemetry/feedbackReport.ts';
import { canSendFeedback, FEEDBACK_KINDS, MAX_FEEDBACK_WORDS, type FeedbackKind, type FeedbackMomentName } from '#lib/telemetry/feedbackSchema.ts';
import type { ToolId } from '#lib/app/toolIds.ts';
import { feedbackWords } from './feedbackMessages.ts';
import FeedbackWindow from './FeedbackWindow.tsx';
import styles from './Feedback.module.css';

/** Words not sent yet: closing the form by a stray click must not lose them while the page is open. */
let unsent = '';

/**
 * The private form (PDK-299). The technical details are read once, when it opens, and shown before they go, so what a
 * person sees is what is sent. A problem may go without a word.
 */
export default function FeedbackDialog({ tool, moment, onClose }: { tool: ToolId; moment: FeedbackMomentName; onClose: () => void }) {
  const t = feedbackWords();
  const [kind, setKind] = useState<FeedbackKind>(moment === 'error' ? 'problem' : 'thought');
  const [details] = useState(feedbackDetails);
  const [words, setWords] = useState(unsent);
  const [phase, setPhase] = useState<'writing' | 'failed' | 'sent'>('writing');
  const sent = phase === 'sent';
  unsent = sent ? '' : words;
  const ready = canSendFeedback(kind, words);

  return (
    <FeedbackWindow title={sent ? t.thanksTitle : t.titles[kind]} onClose={onClose}>
      {sent ? (
        <>
          <div class={`${dialogStyles.body} ${styles.body}`} role="status">
            <p class={styles.text}>{kind === 'problem' ? t.thanksProblem : t.thanksOther}</p>
          </div>
          <div class={dialogStyles.footer}>
            <button type="button" class={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={onClose}>{t.done}</button>
          </div>
        </>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); if (ready) setPhase(sendFeedback(tool, moment, kind, words, details) ? 'sent' : 'failed'); }}>
          <div class={`${dialogStyles.body} ${styles.body}`}>
            <p class={styles.text}>{t.intro[kind]}</p>
            <div class={styles.kinds} role="group" aria-label={t.kindLabel}>
              {FEEDBACK_KINDS.map((k) => <button key={k} type="button" class={styles.kind} aria-pressed={k === kind} onClick={() => setKind(k)}>{t.kinds[k]}</button>)}
            </div>
            <label class={styles.field}>
              <span>{t.label[kind]}</span>
              <textarea class={styles.words} rows={3} maxLength={MAX_FEEDBACK_WORDS} value={words} onInput={(event) => setWords(event.currentTarget.value)} />
            </label>
            <details class={styles.details}>
              <summary>{t.detailsSummary}</summary>
              <dl dir="ltr" lang="en">
                {Object.entries({ tool, moment, ...details.facts }).map(([name, value]) => <div key={name}><dt>{name.replaceAll('_', ' ')}</dt><dd>{value}</dd></div>)}
                {details.steps.length > 0 && <div><dt>steps</dt><dd>{details.steps.join(', ')}</dd></div>}
              </dl>
              <p>{t.detailsNote}</p>
            </details>
            <div class={styles.promise}>
              <p>{t.promise}</p>
              <p>{t.private}</p>
            </div>
            {phase === 'failed' && <p class={styles.failed} role="alert">{t.notSent}</p>}
          </div>
          <div class={dialogStyles.footer}>
            <button type="button" class={`${dialogStyles.button} ${styles.plain}`} onClick={onClose}>{t.notNow}</button>
            <button type="submit" class={`${dialogStyles.button} ${dialogStyles.primary} ${styles.send}`} disabled={!ready}>{t.send}</button>
          </div>
        </form>
      )}
    </FeedbackWindow>
  );
}
