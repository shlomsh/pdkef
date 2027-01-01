import type { ComponentChildren, ComponentType } from 'preact';
import { useState } from 'preact/hooks';
import dialogStyles from '../Dialog.module.css';
import { feedbackDetails, sendFeedback, type FeedbackDetails } from '#lib/telemetry/feedbackReport.ts';
import { canSendFeedback, FEEDBACK_KINDS, MAX_FEEDBACK_WORDS, type FeedbackKind, type FeedbackMomentName, type FeedbackTool } from '#lib/telemetry/feedbackSchema.ts';
import { feedbackWords } from './feedbackMessages.ts';
import styles from './Feedback.module.css';

/** Everything that goes with the words, as a log: what happened, in order, then the device and the page. */
const logText = (tool: FeedbackTool, moment: FeedbackMomentName, { facts, steps }: FeedbackDetails): string => [
  ...steps.map((step) => step.replace(/^(\d+)s (!?)/, (_, at: string, failed: string) => `${`${Math.floor(Number(at) / 60)}:${String(Number(at) % 60).padStart(2, '0')}`.padStart(5)}  ${failed ? 'ERROR ' : ''}`)),
  `   --  tool=${tool} moment=${moment}`,
  `   --  ${Object.entries(facts).map(([name, value]) => `${name}=${value}`).join(' ')}`,
].join('\n');

/** Words not sent yet: closing the form by a stray click must not lose them while the page is open. */
let unsent = '';

/** A guide that may already have the answer, under the box. It opens in a new tab, so the file, the marks and the words stay. */
export interface FeedbackGuide {
  href: string;
  label: string;
  onOpen: () => void;
}

/** What the form is drawn in: the window over a tool, or the card on the feedback page. */
export interface FeedbackFrameProps {
  title: string;
  /** What stands under the title. */
  lead: string;
  size?: 'big' | 'small';
  /** The bird listens with its crest folded, and opens it to say thank you. */
  crest?: 'folded' | 'open';
  onClose: () => void;
  children: ComponentChildren;
}

/**
 * The private form (PDK-299). The technical details are read once, when it opens, and shown before they go, so what a
 * person sees is what is sent. A problem may go without a word from inside a tool; on the feedback page nothing has
 * happened yet for the details to tell, so there `problem` gives the words that ask for it.
 */
export default function FeedbackForm({ tool, moment, kind: startsOn = moment === 'error' ? 'problem' : 'thought', problem, guide, Frame, onClose }: {
  tool: FeedbackTool;
  moment: FeedbackMomentName;
  kind?: FeedbackKind;
  problem?: { lead: string; label: string };
  guide?: FeedbackGuide;
  Frame: ComponentType<FeedbackFrameProps>;
  onClose: () => void;
}) {
  const t = feedbackWords();
  const [kind, setKind] = useState<FeedbackKind>(startsOn);
  const [details] = useState(feedbackDetails);
  const [words, setWords] = useState(unsent);
  const [phase, setPhase] = useState<'writing' | 'failed' | 'sent'>('writing');
  const sent = phase === 'sent';
  unsent = sent ? '' : words;
  const ready = canSendFeedback(kind, moment, words);

  return (
    <Frame title={sent ? t.thanksTitle : t.titles[kind]} lead={sent ? (kind === 'problem' ? t.thanksProblem : t.thanksOther) : (kind === 'problem' && problem?.lead) || t.intro[kind]} size={sent ? 'big' : 'small'} crest={sent ? 'open' : 'folded'} onClose={onClose}>
      {sent ? (
        <div class={`${dialogStyles.body} ${styles.body} ${styles.answers}`}>
          <button type="button" class={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={onClose}>{t.done}</button>
        </div>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); if (ready) setPhase(sendFeedback(tool, moment, kind, words, details) ? 'sent' : 'failed'); }}>
          <div class={`${dialogStyles.body} ${styles.body} ${styles.form}`}>
            <div class={styles.kinds} role="group" aria-label={t.kindLabel}>
              {FEEDBACK_KINDS.map((k) => <button key={k} type="button" class={styles.kind} aria-pressed={k === kind} onClick={() => setKind(k)}>{t.kinds[k]}</button>)}
            </div>
            <label class={styles.field}>
              <span>{(kind === 'problem' && problem?.label) || t.label[kind]}</span>
              <textarea dir={words ? 'auto' : undefined} class={styles.words} rows={2} maxLength={MAX_FEEDBACK_WORDS} placeholder={kind === 'idea' || (kind === 'problem' && problem) ? undefined : t.example} value={words} onInput={(event) => setWords(event.currentTarget.value)} />
            </label>
            {guide && <a class={styles.guide} href={guide.href} target="_blank" rel="noopener" onClick={guide.onOpen}>{guide.label}</a>}
            <div class={styles.log}>
              <details>
                <summary>{moment === 'error' || details.steps.some((step) => step.includes(' !')) ? t.errorLog : t.activityLog}</summary>
                <pre dir="ltr" lang="en" tabIndex={0}>{logText(tool, moment, details)}</pre>
              </details>
              <p>{t.logNote}</p>
            </div>
            <p class={styles.promise}>{t.promise} {t.private}</p>
            {phase === 'failed' && <p class={styles.failed} role="alert">{t.notSent}</p>}
          </div>
          <div class={`${dialogStyles.footer} ${styles.foot}`}>
            {moment !== 'page' && <button type="button" class={`${dialogStyles.button} ${styles.plain}`} onClick={onClose}>{t.notNow}</button>}
            <button type="submit" class={`${dialogStyles.button} ${dialogStyles.primary} ${styles.send}`} disabled={!ready}>{t.send}</button>
          </div>
        </form>
      )}
    </Frame>
  );
}
