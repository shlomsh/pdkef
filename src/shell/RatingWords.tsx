import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { toolLabel } from '#lib/app/toolIds.ts';
import { isMeaningfulComment, STARS, type RatingTool, type Stars } from '#lib/telemetry/ratingSchema.ts';
import { markWordsKept, reportRatingComment, voteKey, type RatingStorage } from '#lib/telemetry/ratingReport.ts';
import { noteDay } from '#lib/text/noteDay.ts';
import type { ShellMessages } from './shellMessages';
import dialogStyles from './Dialog.module.css';
import modalStyles from './RatingModal.module.css';
import styles from './RatingWords.module.css';

export type RatingWordsMessages = Pick<
  ShellMessages,
  | 'ratingWordsLabel' | 'ratingWordsHint' | 'ratingWordsSignature' | 'ratingWordsSigner' | 'ratingWordsPlaceholder' | 'ratingWordsPlace'
  | 'ratingWordsAsk' | 'ratingWordsSendShow' | 'ratingWordsSendPrivate' | 'ratingWordsClose' | 'ratingWordsNowShown' | 'ratingWordsKeptPrivate'
  | 'ratingSendFailed' | 'ratingWordsUnclear' | 'ratingDone'
>;

const STAR_PATH = 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.6l6.1-.8z';

/** As in RatingPrompt: how long a press can still belong to the button that was just there. */
const SETTLE_MS = 500;

/** The words box as the paper they would be pinned on (PinnedNotes.tsx): what a yes would show is in view before anything is typed. */
function WordsNote({ tool, words, starsLabel, messages, onWords }: {
  tool: RatingTool; words: string; starsLabel: string; messages: RatingWordsMessages; onWords: (value: string) => void;
}) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  return (
    <div class={styles.note} data-rating-note>
      <textarea
        id="rating-words"
        class={styles.words}
        name="words"
        rows={2}
        maxLength={500}
        value={words}
        // An empty box follows the page, so its placeholder does too; words follow their own letters.
        dir={words.trim() ? 'auto' : undefined}
        aria-describedby="rating-words-hint"
        placeholder={messages.ratingWordsPlaceholder}
        onInput={(event) => onWords((event.currentTarget as HTMLTextAreaElement).value)}
      />
      <div class={styles.rate}>
        <svg class={styles.stars} viewBox="0 0 120 24" role="img" aria-label={starsLabel}>
          {STARS.map((n) => <path key={n} d={STAR_PATH} transform={`translate(${(n - 1) * 24} 0)`} />)}
        </svg>
        <time class={styles.when} dateTime={today}>{noteDay(today, document.documentElement.lang || 'en')}</time>
      </div>
      <div class={styles.by}>
        <span dir="ltr">{toolLabel(tool)}</span>
        <span>{messages.ratingWordsPlace}</span>
      </div>
    </div>
  );
}

/**
 * The body and footer after five stars (SEO-56). The stars have already gone, so leaving sends nothing more.
 * Words are optional, and nothing about sending shows until there are some. Then one question takes the place of `shareLine`,
 * and its two answers are the send: both look the same, neither is preselected, and only "Send and show them" puts
 * `share` on the wire. Done goes with it, since Done over unsent words lost them silently; the way out says it does not send.
 */
export default function RatingWords({ tool, stars, starsLabel, messages, storage, shareLine, onUnsent, onClose }: {
  tool: RatingTool;
  stars: Stars;
  starsLabel: string;
  messages: RatingWordsMessages;
  storage: RatingStorage | null;
  shareLine: ComponentChildren;
  /** Told whether typed words are waiting, so a stray press outside the dialog does not lose them. */
  onUnsent: (unsent: boolean) => void;
  onClose: () => void;
}) {
  const [words, setWords] = useState('');
  const [sent, setSent] = useState<'shown' | 'private' | null>(null);
  const [problem, setProblem] = useState<'unclear' | 'failed' | null>(null);
  const waiting = sent === null && words.trim() !== '';
  useEffect(() => {
    if (!sent) return onUnsent(waiting);
    // Sent: the dialog shrinks, so the second half of a double press lands outside it. Let the closing line be read.
    const timer = setTimeout(() => onUnsent(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [waiting, sent]);

  // The pressed button is gone once the words went: focus lands on what happened, not on the page behind.
  const sentRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => { if (sent) sentRef.current?.focus(); }, [sent]);

  const send = (share: boolean) => {
    if (!isMeaningfulComment(words)) return setProblem('unclear');
    if (!reportRatingComment(tool, stars, words, share, voteKey(storage))) return setProblem('failed');
    // Words sent private are remembered, so a later visit can offer "Show my words" (PDK-143).
    if (!share) markWordsKept(storage);
    setSent(share ? 'shown' : 'private');
  };
  const answerClass = `${dialogStyles.button} ${dialogStyles.secondary} ${styles.answer}`;

  return (
    <>
      <div class={`${dialogStyles.body} ${modalStyles.body}`}>
        {sent ? (
          <p ref={sentRef} tabIndex={-1} class={`${modalStyles.text} ${styles.sent}`} role="status">
            {sent === 'shown' ? messages.ratingWordsNowShown : messages.ratingWordsKeptPrivate}
          </p>
        ) : (
          <div>
            <label class={styles.label} for="rating-words">{messages.ratingWordsLabel}</label>
            <p id="rating-words-hint" class={styles.hint}>{messages.ratingWordsHint}</p>
            <WordsNote tool={tool} words={words} starsLabel={starsLabel} messages={messages} onWords={(value) => { setWords(value); setProblem(null); }} />
            <p class={styles.sign}>{messages.ratingWordsSignature} <span class={styles.signer}>{messages.ratingWordsSigner}</span></p>
          </div>
        )}
        <div class={sent ? styles.slot : `${styles.slot} ${styles.held}`}>
          {waiting ? (
            <div role="group" aria-labelledby="rating-words-ask">
              <p id="rating-words-ask" class={styles.ask}>{messages.ratingWordsAsk}</p>
              <div class={styles.answers}>
                <button type="button" class={answerClass} onClick={() => send(true)}>{messages.ratingWordsSendShow}</button>
                <button type="button" class={answerClass} onClick={() => send(false)}>{messages.ratingWordsSendPrivate}</button>
              </div>
              {problem && <p class={modalStyles.error} role="alert">{problem === 'unclear' ? messages.ratingWordsUnclear : messages.ratingSendFailed}</p>}
            </div>
          ) : shareLine}
        </div>
      </div>
      <div class={dialogStyles.footer}>
        {waiting ? (
          <button type="button" class={modalStyles.leave} onClick={onClose}>{messages.ratingWordsClose}</button>
        ) : (
          <button type="button" class={`${dialogStyles.button} ${dialogStyles.secondary}`} onClick={onClose}>{messages.ratingDone}</button>
        )}
      </div>
    </>
  );
}
