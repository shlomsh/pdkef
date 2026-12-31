import { useEffect, useRef, useState } from 'preact/hooks';
import type { RatingTool, Stars, VoteKey } from '#lib/telemetry/ratingSchema.ts';
import { isMeaningfulComment, STARS } from '#lib/telemetry/ratingSchema.ts';
import { markRated, rate, reportRatingChange, reportRatingComment, voteKey, type RatingStorage } from '#lib/telemetry/ratingReport.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { ShellMessages } from './shellMessages';
import { useModalDialog } from './useModalDialog.ts';
import RatingWords, { type RatingWordsMessages } from './RatingWords.tsx';
import dialogStyles from './Dialog.module.css';
import { STAR_PATH } from './RatingStars.tsx';
import FeedbackLink from './feedback/FeedbackLink.tsx';
import styles from './RatingModal.module.css';

export type RatingModalMessages = Pick<
  ShellMessages,
  | 'ratingModalTitle' | 'ratingModalIntro' | 'ratingNotNow' | 'ratingExplainTitle' | 'ratingExplainBody' | 'ratingExplainLabel' | 'ratingExplainHint'
  | 'ratingBack' | 'ratingSendFailed' | 'ratingWordsUnclear' | 'ratingChangeFailed' | 'ratingThanksTitle' | 'ratingThanksHighModal' | 'ratingShareLead' | 'ratingThanksLowModal' | 'ratingDone'
  | 'ratingShare' | 'ratingShareCopied' | 'ratingStarGithub' | 'ratingCommentSend' | 'ratingStarOne' | 'ratingStarOther'
  | 'ratingHelpPrompt' | 'ratingReportBug' | 'ratingSuggestIdea'
> & RatingWordsMessages;

/** A low rating needs a real reason: this many characters once trimmed, about a short sentence. Send stays off below it. */
const MIN_REASON_LENGTH = 20;

type Step = 'pick' | 'explain' | 'thanks';

/** PDK-143: the vote this browser already cast, being changed from the quiet line on a later visit. */
export interface RatingChange {
  key: VoteKey;
  tool: RatingTool;
  stars: Stars;
}

/** One to four stars picked in the review window (ReviewWindow.tsx), which asks for the stars itself: this dialog then starts at the reason. */
export interface LowRating {
  stars: Stars;
  /** A reason typed before going back to change the stars. */
  words: string;
  /** Back to the review window's stars, with what was typed. */
  onBack: (words: string) => void;
  /** Five after all, already sent: the review window takes the words. */
  onFive: () => void;
}

/** The five buttons that pick a rating. With a pick made (the reason step) they show it: filled up to it, pressed on it. */
function StarRow({ size, wide = false, stars, starLabel, onPick }: { size: number; wide?: boolean; stars: Stars | null; starLabel: (n: number) => string; onPick: (n: Stars) => void }) {
  return (
    <div class={wide ? `${styles.stars} ${styles.wide}` : styles.stars}>
      {STARS.map((n) => (
        <button
          key={n}
          type="button"
          class={styles.star}
          aria-label={starLabel(n)}
          aria-pressed={stars === null ? undefined : n === stars}
          data-filled={stars !== null && n <= stars ? 'true' : undefined}
          onClick={() => onPick(n)}
        >
          <svg width={size} height={size} viewBox="0 0 24 24" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
            <path d={STAR_PATH} />
          </svg>
        </button>
      ))}
    </div>
  );
}

/** The first step: five stars over the ask, so rating is the first thing to do and not the text; or, when changing a vote, its stars filled in and a line if the change did not go through. */
function PickStep({ messages, stars, failed, starLabel, onPick }: {
  messages: RatingModalMessages; stars: Stars | null; failed: boolean; starLabel: (n: number) => string; onPick: (n: Stars) => void;
}) {
  return (
    <>
      <StarRow size={46} wide stars={stars} starLabel={starLabel} onPick={onPick} />
      <p class={styles.text}>{messages.ratingModalIntro}</p>
      {failed && <p class={styles.error} role="alert">{messages.ratingChangeFailed}</p>}
    </>
  );
}

/** One to four stars: what happened. The notice under the box is why the last Send did not go (not words, or not delivered). */
function ExplainStep({ messages, stars, starLabel, onPick, words, longEnough, problem, onWords, onSubmit }: {
  messages: RatingModalMessages; stars: Stars | null; starLabel: (n: number) => string; onPick: (n: Stars) => void;
  words: string; longEnough: boolean; problem: 'unclear' | 'failed' | null; onWords: (value: string) => void; onSubmit: (event: Event) => void;
}) {
  return (
    <form id="rating-explain" onSubmit={onSubmit}>
      <StarRow size={28} stars={stars} starLabel={starLabel} onPick={onPick} />
      <p class={styles.text}>{messages.ratingExplainBody}</p>
      <textarea
        class={styles.words}
        name="words"
        rows={4}
        maxLength={500}
        value={words}
        aria-label={messages.ratingExplainLabel}
        placeholder={messages.ratingExplainLabel}
        onInput={(event) => onWords((event.currentTarget as HTMLTextAreaElement).value)}
      />
      {!longEnough && <p class={styles.hint}>{messages.ratingExplainHint}</p>}
      {problem && <p class={styles.error} role="alert">{problem === 'unclear' ? messages.ratingWordsUnclear : messages.ratingSendFailed}</p>}
    </form>
  );
}

/** Beside the reason: a bug goes to the private form (PDK-299), which carries the technical details, and an idea to GitHub, where a person can be answered. */
function ReasonHelp({ tool, githubUrl, messages }: { tool: RatingTool; githubUrl: string; messages: RatingModalMessages }) {
  return (
    <div class={styles.help}>
      <p class={styles.helpText}>{messages.ratingHelpPrompt}</p>
      <div class={styles.helpLinks}>
        <FeedbackLink tool={tool} moment="button" kind="problem" className={styles.helpLink}>{messages.ratingReportBug}</FeedbackLink>
        <a class={styles.helpLink} href={`${githubUrl}/discussions/categories/ideas`} target="_blank" rel="noopener noreferrer">{messages.ratingSuggestIdea}</a>
      </div>
    </div>
  );
}

function titleOf(step: Step, stars: Stars | null, messages: RatingModalMessages): string {
  if (step === 'pick') return messages.ratingModalTitle;
  if (step === 'explain') return messages.ratingExplainTitle;
  return stars === 5 ? messages.ratingThanksHighModal : messages.ratingThanksTitle;
}

/**
 * The rating ask as a modal, opened by RatingPrompt after a finished download. Five stars send at once, then may leave words;
 * one to four stars ask what happened first and send the rating and the words together, so a low vote
 * always arrives with its reason. On the reason step the picked stars stay in view and can be changed, and five goes straight to the five-star thanks. Not now, Escape and the backdrop all leave without sending anything.
 * With `change` it changes that earlier vote instead: the pick step shows the current stars, a different pick sends one change and goes straight to the thanks (no reason step).
 * With `low` the stars were picked elsewhere, so it opens on the reason.
 * `showModal()` through useModalDialog, so it also shows over a fullscreen editor.
 */
export default function RatingModal({
  tool,
  messages,
  storage,
  githubUrl,
  share,
  onClose,
  change,
  low,
}: {
  tool: RatingTool;
  messages: RatingModalMessages;
  storage: RatingStorage | null;
  githubUrl: string;
  /** Telling others, offered beside the five-star thanks. */
  share?: { state: 'idle' | 'copied' | 'link'; link: string; onShare: (event: Event) => void };
  onClose: () => void;
  change?: RatingChange;
  low?: LowRating;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [step, setStep] = useState<Step>(low ? 'explain' : 'pick');
  const [stars, setStars] = useState<Stars | null>(change?.stars ?? low?.stars ?? null);
  const [words, setWords] = useState(low?.words ?? '');
  const [failed, setFailed] = useState(false);
  const [unclear, setUnclear] = useState(false);
  useModalDialog(dialogRef, true, onClose, { escape: 'cancel' });

  const pickChange = (c: RatingChange, n: Stars) => {
    if (n === c.stars) return;
    // Not sent (offline): say so and leave the device as it was, so it never shows stars the server does not have.
    if (!reportRatingChange(c.tool, c.key, { stars: n })) {
      setFailed(true);
      return;
    }
    setFailed(false);
    markRated(storage, c.tool, n, c.key);
    setStars(n);
    setStep('thanks');
  };

  const pick = (n: Stars) => {
    if (change) return pickChange(change, n);
    setStars(n);
    if (n === 5) {
      rate(storage, tool, n);
      if (low) return low.onFive();
      setStep('thanks');
    } else {
      setStep('explain');
    }
  };

  const send = (event: Event) => {
    event.preventDefault();
    const text = words.trim();
    if (stars === null || text.length < MIN_REASON_LENGTH) return;
    // Long enough but not words: ask for a few real ones, and send neither the words nor the vote.
    if (!isMeaningfulComment(text)) {
      setUnclear(true);
      return;
    }
    // The words go first: if they cannot be sent the rating stays unsent too, so a low vote never lands without its reason.
    if (!reportRatingComment(tool, stars, text, false, voteKey(storage))) {
      setFailed(true);
      return;
    }
    rate(storage, tool, stars);
    setFailed(false);
    setStep('thanks');
  };

  // Typed words not sent yet: a press on the backdrop must not lose them. Escape and the buttons still leave.
  const unsent = useRef(false);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  // The pressed star is gone on the next step: focus goes to its title, not to the page behind.
  useEffect(() => { if (step !== 'pick') titleRef.current?.focus(); }, [step]);

  const longEnough = words.trim().length >= MIN_REASON_LENGTH;
  const starLabel = (n: number) => (n === 1 ? messages.ratingStarOne : formatMessage(messages.ratingStarOther, { count: String(n) }));
  return (
    <dialog
      ref={dialogRef}
      class={`${dialogStyles.dialog} ${dialogStyles.narrow} ${styles.modal}`}
      aria-labelledby="rating-modal-title"
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget && !unsent.current) onClose(); }}
    >
      <div class={dialogStyles.header}>
        {/* showModal() focuses the first focusable element: the heading takes it, so no star looks picked. */}
        <h3 ref={titleRef} id="rating-modal-title" class={styles.title} tabIndex={-1} autofocus>{titleOf(step, stars, messages)}</h3>
      </div>
      {step === 'thanks' && stars === 5 ? (
        <RatingWords
          tool={change?.tool ?? tool} stars={stars} starsLabel={starLabel(5)} messages={messages} storage={storage} onClose={onClose}
          onUnsent={(waiting) => { unsent.current = waiting; }}
          shareLine={share && (
            <div class={styles.quiet}>
              {messages.ratingShareLead}
              {share.state === 'link' ? (
                <a class={styles.link} href={share.link}>{messages.ratingShare}</a>
              ) : (
                <button type="button" class={styles.link} onClick={share.onShare}>
                  {share.state === 'copied' ? messages.ratingShareCopied : messages.ratingShare}
                </button>
              )}
              <a class={styles.link} href={githubUrl} target="_blank" rel="noopener noreferrer">{messages.ratingStarGithub}</a>
            </div>
          )}
        />
      ) : (
        <>
          <div class={`${dialogStyles.body} ${styles.body}`}>
            {step === 'pick' && <PickStep messages={messages} stars={change?.stars ?? null} failed={failed && !!change} starLabel={starLabel} onPick={pick} />}
            {step === 'explain' && (
              <ExplainStep
                messages={messages} stars={stars} starLabel={starLabel} onPick={pick} words={words} longEnough={longEnough}
                problem={unclear ? 'unclear' : failed ? 'failed' : null}
                onWords={(value) => { setWords(value); setFailed(false); setUnclear(false); }}
                onSubmit={send}
              />
            )}
            {step === 'explain' && <ReasonHelp tool={tool} githubUrl={githubUrl} messages={messages} />}
            {step === 'thanks' && <p class={styles.text} role="status">{messages.ratingThanksLowModal}</p>}
          </div>
          <div class={dialogStyles.footer}>
            {step === 'pick' && <button type="button" class={styles.leave} onClick={onClose}>{messages.ratingNotNow}</button>}
            {step === 'explain' && (
              <>
                <button type="button" class={`${dialogStyles.button} ${dialogStyles.secondary}`} onClick={onClose}>{messages.ratingNotNow}</button>
                <button type="button" class={`${dialogStyles.button} ${dialogStyles.secondary}`} onClick={() => (low ? low.onBack(words) : setStep('pick'))}>{messages.ratingBack}</button>
                <button type="submit" form="rating-explain" class={`${dialogStyles.button} ${dialogStyles.primary} ${styles.send}`} disabled={!longEnough}>{messages.ratingCommentSend}</button>
              </>
            )}
            {step === 'thanks' && <button type="button" class={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={onClose}>{messages.ratingDone}</button>}
          </div>
        </>
      )}
    </dialog>
  );
}
