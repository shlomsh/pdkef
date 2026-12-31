import { useEffect, useRef, useState } from 'preact/hooks';
import { sendFeedback } from '#lib/telemetry/feedbackReport.ts';
import { MAX_FEEDBACK_WORDS } from '#lib/telemetry/feedbackSchema.ts';
import { feedbackWords } from '#shell/feedback/feedbackMessages.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import styles from './DidYouKnow.module.css';

/** What people who leave without a file wanted, as far as we can guess, in the order shown. Said as what they asked of the tool, never
 * as an apology of theirs (Shlomi, 2026-12-31). Failures are not here: error reports tell those.
 * `another_job`: they came to edit, sign or merge, so it was the wrong tool rather than a loss. */
const LEAVE_REASONS = ['privacy', 'find', 'easier', 'result', 'another_job', 'trying', 'other'] as const;
export type LeaveReason = (typeof LEAVE_REASONS)[number];

/**
 * What they needed, in one tap (Shlomi, 2026-12-31: ready answers instead of typing). Each answer names
 * something we can act on, and its own question then asks for the detail. The tap is the whole answer; words are extra, and go to `/api/report` with the answer beside them and nothing else.
 */
export default function WhyLeave({ onAnswer, onWriting }: { onAnswer: (reason: LeaveReason) => void; onWriting: () => void }) {
  const { why: t } = useRedactMessages().clearing.didYouKnow;
  const form = feedbackWords();
  const [reason, setReason] = useState<LeaveReason | null>(null);
  const [words, setWords] = useState('');
  const next = useRef<HTMLFormElement | null>(null);
  // The tapped answer is gone: the keyboard and a screen reader go on at the question that replaced it. Not in its box, which
  // would open a phone's keyboard over the card.
  useEffect(() => { next.current?.focus(); }, [reason]);
  const [phase, setPhase] = useState<'writing' | 'failed' | 'sent'>('writing');

  if (!reason) {
    return (
      <div class={styles.why} role="group" aria-labelledby="did-you-know-why">
        <p id="did-you-know-why">{t.early} <strong>{t.question}</strong></p>
        <div class={styles.reasons}>
          {LEAVE_REASONS.map((r) => <button key={r} type="button" class={styles.reason} onClick={() => { setReason(r); onAnswer(r); }}>{t.reasons[r]}</button>)}
        </div>
      </div>
    );
  }
  if (phase === 'sent') return <div class={styles.why} role="status"><p><strong>{form.thanksTitle}.</strong> {form.promise}</p></div>;
  return (
    <form ref={next} tabIndex={-1} aria-label={t.more[reason]} class={styles.why} onSubmit={(event) => { event.preventDefault(); if (words.trim()) setPhase(sendFeedback('redact', 'leaving', 'thought', words, { facts: { reason }, steps: [] }) ? 'sent' : 'failed'); }}>
      <label>
        <span><strong>{t.thanks}</strong> {t.more[reason]}</span>
        <textarea dir="auto" class={styles.words} rows={2} maxLength={MAX_FEEDBACK_WORDS} value={words} onInput={(event) => { setWords(event.currentTarget.value); onWriting(); }} />
      </label>
      {phase === 'failed' && <p role="alert">{form.notSent}</p>}
      <button type="submit" class={styles.send} disabled={!words.trim()}>{form.send}</button>
    </form>
  );
}
