import { useState } from 'preact/hooks';
import dialogStyles from '../Dialog.module.css';
import { feedbackDetails, sendFeedback, type FeedbackDetails } from '#lib/telemetry/feedbackReport.ts';
import { canSendFeedback, FEEDBACK_KINDS, MAX_FEEDBACK_WORDS, type FeedbackKind, type FeedbackMomentName } from '#lib/telemetry/feedbackSchema.ts';
import type { ToolId } from '#lib/app/toolIds.ts';
import { feedbackWords } from './feedbackMessages.ts';
import FeedbackWindow from './FeedbackWindow.tsx';
import styles from './Feedback.module.css';

/** Everything that goes with the words, as a log: what happened, in order, then the device and the page. */
const logText = (tool: ToolId, moment: FeedbackMomentName, { facts, steps }: FeedbackDetails): string => [
  ...steps.map((step) => step.replace(/^(\d+)s (!?)/, (_, at: string, failed: string) => `${`${Math.floor(Number(at) / 60)}:${String(Number(at) % 60).padStart(2, '0')}`.padStart(5)}  ${failed ? 'ERROR ' : ''}`)),
  `   --  tool=${tool} moment=${moment}`,
  `   --  ${Object.entries(facts).map(([name, value]) => `${name}=${value}`).join(' ')}`,
].join('\n');

/** Words not sent yet: closing the form by a stray click must not lose them while the page is open. */
let unsent = '';

/**
 * The private form (PDK-299). The technical details are read once, when it opens, and shown before they go, so what a
 * person sees is what is sent. A problem may go without a word.
 */
export default function FeedbackDialog({ tool, moment, kind: startsOn = moment === 'error' ? 'problem' : 'thought', onClose }: { tool: ToolId; moment: FeedbackMomentName; kind?: FeedbackKind; onClose: () => void }) {
  const t = feedbackWords();
  const [kind, setKind] = useState<FeedbackKind>(startsOn);
  const [details] = useState(feedbackDetails);
  const [words, setWords] = useState(unsent);
  const [phase, setPhase] = useState<'writing' | 'failed' | 'sent'>('writing');
  const sent = phase === 'sent';
  unsent = sent ? '' : words;
  const ready = canSendFeedback(kind, words);

  return (
    <FeedbackWindow title={sent ? t.thanksTitle : t.titles[kind]} lead={sent ? (kind === 'problem' ? t.thanksProblem : t.thanksOther) : t.intro[kind]} size={sent ? 'big' : 'small'} crest={sent ? 'open' : 'folded'} onClose={onClose}>
      {sent ? (
        <div class={`${dialogStyles.body} ${styles.body} ${styles.answers}`}>
          <button type="button" class={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={onClose}>{t.done}</button>
        </div>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); if (ready) setPhase(sendFeedback(tool, moment, kind, words, details) ? 'sent' : 'failed'); }}>
          <div class={`${dialogStyles.body} ${styles.body}`}>
            <div class={styles.kinds} role="group" aria-label={t.kindLabel}>
              {FEEDBACK_KINDS.map((k) => <button key={k} type="button" class={styles.kind} aria-pressed={k === kind} onClick={() => setKind(k)}>{t.kinds[k]}</button>)}
            </div>
            <label class={styles.field}>
              <span>{t.label[kind]}</span>
              <textarea dir="auto" class={styles.words} rows={3} maxLength={MAX_FEEDBACK_WORDS} value={words} onInput={(event) => setWords(event.currentTarget.value)} />
            </label>
            <div class={styles.log}>
              <details>
                <summary>{moment === 'error' || details.steps.some((step) => step.includes(' !')) ? t.errorLog : t.activityLog}</summary>
                <pre dir="ltr" lang="en" tabIndex={0}>{logText(tool, moment, details)}</pre>
              </details>
              <p>{t.logNote}</p>
            </div>
            <div class={styles.promise}>
              <p>{t.promise}</p>
              <p>{t.private}</p>
            </div>
            {phase === 'failed' && <p class={styles.failed} role="alert">{t.notSent}</p>}
          </div>
          <div class={`${dialogStyles.footer} ${styles.foot}`}>
            <button type="button" class={`${dialogStyles.button} ${styles.plain}`} onClick={onClose}>{t.notNow}</button>
            <button type="submit" class={`${dialogStyles.button} ${dialogStyles.primary} ${styles.send}`} disabled={!ready}>{t.send}</button>
          </div>
        </form>
      )}
    </FeedbackWindow>
  );
}
