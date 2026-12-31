import { useEffect, useRef, useState } from 'preact/hooks';
import { sendFeedback } from '#lib/telemetry/feedbackReport.ts';
import { MAX_FEEDBACK_WORDS } from '#lib/telemetry/feedbackSchema.ts';
import { feedbackWords } from '#shell/feedback/feedbackMessages.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import styles from './DidYouKnow.module.css';

/** What people who leave without a file wanted, as far as we can guess, in the order shown. Said as what they asked of the tool, never
 * as an apology of theirs (Shlomi, 2026-12-31). Failures are not here: error reports tell those.
 * `another_job`: they came to edit, sign or merge, so it was the wrong tool rather than a loss. */
const LEAVE_REASONS = ['privacy', 'find', 'easier', 'result', 'another_job', 'trying'] as const;
export type LeaveReason = (typeof LEAVE_REASONS)[number];

/**
 * What would have helped: ready answers, as many as fit, and a few words, all on one card (Shlomi, 2026-12-31). Each answer names
 * something we can act on, and the box then asks about the last one chosen. Nothing goes before Send. The words go to
 * `/api/report` with the answers beside them and nothing else.
 */
export default function WhyLeave({ onAnswer, onTouch }: { onAnswer: (reasons: LeaveReason[]) => void; onTouch: () => void }) {
  const { why: t } = useRedactMessages().clearing.didYouKnow;
  const form = feedbackWords();
  /** In the order they were chosen. */
  const [reasons, setReasons] = useState<LeaveReason[]>([]);
  const [words, setWords] = useState('');
  const [phase, setPhase] = useState<'asking' | 'failed' | 'sent'>('asking');
  const thanks = useRef<HTMLDivElement | null>(null);
  // The Send button is gone: the keyboard and a screen reader go on at the thanks that replaced it.
  useEffect(() => { if (phase === 'sent') thanks.current?.focus(); }, [phase]);

  const said = words.trim() !== '';
  const send = (event: Event) => {
    event.preventDefault();
    if (said && !sendFeedback('redact', 'leaving', 'thought', words, { facts: Object.fromEntries(reasons.map((r) => [r, 'yes'])), steps: [] })) return setPhase('failed');
    onAnswer(reasons);
    setPhase('sent');
  };

  if (phase === 'sent') return <div ref={thanks} tabIndex={-1} class={styles.why} role="status"><p><strong>{t.thanks}</strong> {said && form.promise}</p></div>;
  const last = reasons.at(-1);
  const box = last ? t.more[last] : t.words;
  return (
    <form class={styles.why} aria-labelledby="did-you-know-why" onSubmit={send}>
      <p id="did-you-know-why">{t.early} <strong>{t.question}</strong></p>
      <div class={styles.reasons}>
        {LEAVE_REASONS.map((r) => (
          <button key={r} type="button" class={styles.reason} aria-pressed={reasons.includes(r)} onClick={() => { onTouch(); setReasons(reasons.includes(r) ? reasons.filter((one) => one !== r) : [...reasons, r]); }}>{t.reasons[r]}</button>
        ))}
      </div>
      <textarea dir={words ? 'auto' : undefined} class={styles.words} rows={2} maxLength={MAX_FEEDBACK_WORDS} aria-label={box} placeholder={box} value={words} onInput={(event) => { setWords(event.currentTarget.value); onTouch(); }} />
      {phase === 'failed' && <p role="alert">{form.notSent}</p>}
      <button type="submit" class={styles.send} disabled={!said && !last}>{form.send}</button>
    </form>
  );
}
