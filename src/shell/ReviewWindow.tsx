import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toolLabel } from '#lib/app/toolIds.ts';
import { readRatingPlace, type RatingPlace } from '#lib/telemetry/ratingPlace.ts';
import { markWordsKept, rate, reportRatingComment, voteKey, type RatingStorage } from '#lib/telemetry/ratingReport.ts';
import { isMeaningfulComment, MAX_COMMENT_LENGTH, STARS, type RatingTool, type Stars } from '#lib/telemetry/ratingSchema.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { noteDay } from '#lib/text/noteDay.ts';
import FeedbackLink from './feedback/FeedbackLink.tsx';
import MoodLogo from './MoodLogo.tsx';
import { FiveStars, STAR_PATH } from './RatingStars.tsx';
import type { ShellMessages } from './shellMessages';
import { useModalDialog } from './useModalDialog.ts';
import styles from './ReviewWindow.module.css';

export type ReviewWindowMessages = Pick<
  ShellMessages,
  | 'ratingModalTitle' | 'ratingStarOne' | 'ratingStarOther' | 'ratingCommentSend' | 'ratingSendFailed' | 'ratingWordsUnclear'
  | 'ratingWordsSignature' | 'ratingWordsSigner'
  | 'ratingExplainTitle' | 'ratingExplainBody' | 'ratingExplainPrivate' | 'ratingExplainLabel' | 'ratingExplainHint' | 'ratingReportBug' | 'ratingThanksTitle' | 'ratingThanksLowModal'
  | 'reviewAskSub' | 'reviewFiveTitle' | 'reviewFiveQuestion' | 'reviewAgainTitle' | 'reviewAgainQuestion' | 'reviewWordsSub' | 'reviewPlaceholder'
  | 'reviewHide' | 'reviewThanksTitle' | 'reviewShown' | 'reviewHidden' | 'reviewClose'
>;

/** Where the window opens: at the stars, at what follows stars just given elsewhere (the reason for one to four, the words for five), or at the words for someone who gave five stars on an earlier visit. */
type ReviewStart = 'stars' | 'reason' | 'five' | 'again';

/** What happened in the window, said plainly: it opened, asking for stars or for words, or words were sent. Never the stars or the words. */
export type ReviewDid = { action: 'see_review_window'; asks: 'stars' | 'words' } | { action: 'send_review'; asks: 'stars' | 'words'; hidden: boolean };

/** Long enough to see the hoopoe answer the stars before the window moves on. */
export const MOOD_MS = 900;
/** As in RatingPrompt: how long a press can still belong to the button that was just there. */
const SETTLE_MS = 500;
/** A low rating needs a real reason: this many characters once trimmed, about a short sentence. */
const MIN_REASON_LENGTH = 20;

/** Five gold stars. The one under the mouse or the keyboard fills up to itself, and so does the hoopoe's mood (`onLook`); one press picks. `given`: stars already picked that can still be changed. */
export function StarPicker({ look, picked, given, messages, onLook, onPick }: {
  look: Stars | null; picked: boolean; given?: Stars; messages: Pick<ReviewWindowMessages, 'ratingStarOne' | 'ratingStarOther'>; onLook: (stars: Stars | null) => void; onPick: (stars: Stars) => void;
}) {
  return (
    <div class={given ? `${styles.pick} ${styles.given}` : styles.pick} onPointerLeave={() => onLook(null)} onFocusOut={() => onLook(null)}>
      {STARS.map((n) => (
        <button
          key={n}
          type="button"
          class={styles.star}
          aria-label={n === 1 ? messages.ratingStarOne : formatMessage(messages.ratingStarOther, { count: String(n) })}
          aria-disabled={picked || undefined}
          aria-pressed={given && n === given}
          data-filled={look !== null && n <= look ? 'true' : undefined}
          onPointerEnter={(event) => { if (event.pointerType === 'mouse') onLook(n); }}
          onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) onLook(n); }}
          onClick={() => onPick(n)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={STAR_PATH} /></svg>
        </button>
      ))}
    </div>
  );
}

/** The paper a note is on, as the site shows it (PinnedNotes.tsx): what is written, the stars and the day, the tool and the place. */
function Note({ tool, place, starsLabel, children }: { tool: RatingTool; place: RatingPlace | null; starsLabel: string; children: ComponentChildren }) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  return (
    <div class={styles.note} data-rating-note>
      {children}
      <div class={styles.rate}>
        <FiveStars className={styles.stars} label={starsLabel} />
        <time dateTime={today}>{noteDay(today, document.documentElement.lang || 'en')}</time>
      </div>
      <div class={styles.by}>
        <span dir="ltr">{toolLabel(tool)}</span>
        {place && (
          <span dir="ltr" class={styles.place} data-rating-place>
            <img class={styles.flag} src={`/flags/${place.country}.svg`} alt="" width="21" height="14" onError={(event) => event.currentTarget.remove()} />
            {place.place}
          </span>
        )}
      </div>
    </div>
  );
}

/** Why the last Send did not go: too short for a reason, not words, or not delivered. */
type Problem = 'short' | 'unclear' | 'failed';

function ProblemLine({ problem, messages }: { problem: Problem | null; messages: ReviewWindowMessages }) {
  if (!problem) return null;
  const line = { short: messages.ratingExplainHint, unclear: messages.ratingWordsUnclear, failed: messages.ratingSendFailed }[problem];
  return <p class={problem === 'short' ? styles.nudge : styles.error} role="alert">{line}</p>;
}

/** The signature, and Send beside it. */
function SignedSend({ messages, empty }: { messages: ReviewWindowMessages; empty: boolean }) {
  return (
    <div class={styles.end}>
      <p class={styles.sign}>{messages.ratingWordsSignature} <span class={styles.signer}>{messages.ratingWordsSigner}</span></p>
      <button type="submit" class={styles.send} disabled={empty}>{messages.ratingCommentSend}</button>
    </div>
  );
}

/** A few words on the paper. They may be shown on the site unless the box under them is ticked, and it says so before Send. */
function WordsForm({ tool, question, place, starsLabel, messages, words, problem, onWords, onSend }: {
  tool: RatingTool; question: string; place: RatingPlace | null; starsLabel: string; messages: ReviewWindowMessages;
  words: string; problem: Problem | null; onWords: (words: string) => void; onSend: (hidden: boolean) => void;
}) {
  const [hidden, setHidden] = useState(false);
  return (
    <form onSubmit={(event) => { event.preventDefault(); onSend(hidden); }}>
      <Note tool={tool} place={place} starsLabel={starsLabel}>
        <label class={styles.question} for="review-words">{question}</label>
        <textarea
          id="review-words"
          class={styles.words}
          rows={3}
          maxLength={MAX_COMMENT_LENGTH}
          value={words}
          // An empty box follows the page, so its placeholder does too; words follow their own letters.
          dir={words.trim() ? 'auto' : undefined}
          placeholder={messages.reviewPlaceholder}
          onInput={(event) => onWords(event.currentTarget.value)}
        />
      </Note>
      <label class={styles.hide}>
        <input type="checkbox" checked={hidden} onChange={(event) => setHidden(event.currentTarget.checked)} />
        {messages.reviewHide}
      </label>
      <ProblemLine problem={problem} messages={messages} />
      <SignedSend messages={messages} empty={words.trim() === ''} />
    </form>
  );
}

/** One to four stars: what happened, in plain type, since these words are never shown. The stars are sent with them, so a low vote always arrives with its reason. */
function ReasonForm({ tool, messages, words, problem, onWords, onSend }: {
  tool: RatingTool; messages: ReviewWindowMessages; words: string; problem: Problem | null; onWords: (words: string) => void; onSend: () => void;
}) {
  return (
    <>
      <form onSubmit={(event) => { event.preventDefault(); onSend(); }}>
        <textarea
          class={`${styles.words} ${styles.reason}`}
          rows={4}
          maxLength={MAX_COMMENT_LENGTH}
          value={words}
          dir={words.trim() ? 'auto' : undefined}
          aria-label={messages.ratingExplainLabel}
          aria-describedby="review-private"
          placeholder={messages.ratingExplainHint}
          onInput={(event) => onWords(event.currentTarget.value)}
        />
        <p id="review-private" class={styles.private}>{messages.ratingExplainPrivate}</p>
        <ProblemLine problem={problem} messages={messages} />
        <SignedSend messages={messages} empty={words.trim() === ''} />
      </form>
      {/* A bug goes to the private form (PDK-299), which carries the technical details. Outside this form: that one is a form too. */}
      <div class={styles.foot}><FeedbackLink tool={tool} moment="button" kind="problem" className={styles.bug}>{messages.ratingReportBug}</FeedbackLink></div>
    </>
  );
}

type Step = ReviewStart | 'shown' | 'hidden' | 'told';

const headOf = (step: Step, m: ReviewWindowMessages): [title: string, line: string] => ({
  stars: [m.ratingModalTitle, m.reviewAskSub],
  reason: [m.ratingExplainTitle, m.ratingExplainBody],
  five: [m.reviewFiveTitle, m.reviewWordsSub],
  again: [m.reviewAgainTitle, m.reviewWordsSub],
  shown: [m.reviewThanksTitle, m.reviewShown],
  hidden: [m.reviewThanksTitle, m.reviewHidden],
  told: [m.ratingThanksTitle, m.ratingThanksLowModal],
} satisfies Record<Step, [string, string]>)[step];

/**
 * PDK-303: the question Redact, Sign, Highlight, Merge and Scan ask after a download or a share. Stars first, then, after five of them, a few words on the paper they would be
 * pinned on; someone who gave five stars on an earlier visit starts at the words. Five stars are sent as they are picked; one to
 * four ask what happened first, with the stars still there to change, and are sent with that reason, which is private. The words may be shown on the site (each
 * is still approved by hand) unless "Please don't show this" is ticked. The X, Escape and a press outside all
 * leave; a press outside does nothing while unsent words are waiting.
 * `given` is the stars picked before it opened, for the reason and the words that follow them.
 * `lead` is what the tool says of the file just saved, under the stars.
 */
export default function ReviewWindow({ tool, start, given = null, messages, storage, lead, onDid, onClose }: {
  tool: RatingTool;
  start: ReviewStart;
  given?: Stars | null;
  messages: ReviewWindowMessages;
  storage: RatingStorage | null;
  lead?: ComponentChildren;
  onDid?: (did: ReviewDid) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [step, setStep] = useState<Step>(start);
  /** The star under the mouse or the keyboard, while the stars can be picked. */
  const [hover, setHover] = useState<Stars | null>(null);
  const [picked, setPicked] = useState<Stars | null>(given);
  const [words, setWords] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [place, setPlace] = useState<RatingPlace | null>(null);
  useModalDialog(dialogRef, true, onClose, { escape: 'cancel' });

  useEffect(() => {
    const closed = new AbortController();
    void readRatingPlace(closed.signal).then((found) => { if (!closed.signal.aborted) setPlace(found); }); // reason: it never rejects
    return () => closed.abort();
  }, []);

  useEffect(() => {
    if (step !== 'stars' || picked === null) return;
    const timer = setTimeout(() => setStep(picked === 5 ? 'five' : 'reason'), MOOD_MS);
    return () => clearTimeout(timer);
  }, [step, picked]);

  // What was pressed is gone on the next step: focus goes to its title, not to the page behind.
  useEffect(() => { if (step !== start) titleRef.current?.focus(); }, [step]);

  const sent = step === 'shown' || step === 'hidden' || step === 'told';
  const unsent = !sent && words.trim() !== '';
  // The window shrinks once the words are sent, so the second half of a double press can land outside it.
  const sentAt = useRef(0);
  const pressOutside = () => { if (!unsent && Date.now() - sentAt.current >= SETTLE_MS) onClose(); };

  const pick = (stars: Stars) => {
    if (picked !== null) return;
    if (stars === 5) rate(storage, tool, stars);
    setHover(null);
    setPicked(stars);
  };

  /** Other stars, picked beside the reason. Five after all: what was typed told of a problem, so the note starts empty. */
  const repick = (stars: Stars) => {
    setHover(null);
    setPicked(stars);
    if (stars < 5) return;
    rate(storage, tool, stars);
    type('');
    setStep('five');
  };

  const type = (value: string) => {
    setWords(value);
    setProblem(null);
  };

  const sendReason = () => {
    if (picked === null) return;
    if (words.trim().length < MIN_REASON_LENGTH) return setProblem('short');
    if (!isMeaningfulComment(words)) return setProblem('unclear');
    // The words go first: if they cannot be sent the rating stays unsent too, so a low vote never lands without its reason.
    if (!reportRatingComment(tool, picked, words.trim(), false, voteKey(storage))) return setProblem('failed');
    rate(storage, tool, picked);
    sentAt.current = Date.now();
    setStep('told');
  };

  const send = (hidden: boolean) => {
    if (!isMeaningfulComment(words)) return setProblem('unclear');
    if (!reportRatingComment(tool, 5, words, !hidden, voteKey(storage))) return setProblem('failed');
    // Words sent private are remembered, so a later visit can offer "Show my words" (PDK-143).
    if (hidden) markWordsKept(storage, tool);
    onDid?.({ action: 'send_review', asks: start === 'again' ? 'words' : 'stars', hidden });
    sentAt.current = Date.now();
    setStep(hidden ? 'hidden' : 'shown');
  };

  const [title, line] = headOf(step, messages);
  // Worked out, never kept: Chrome reports the focus leaving a pressed star after the press, and that must not bring old stars back.
  const look = step === 'reason' ? hover ?? picked : picked ?? (step === 'stars' ? hover : 5);
  const starsLabel = formatMessage(messages.ratingStarOther, { count: '5' });
  return (
    <dialog
      ref={dialogRef}
      class={step === 'stars' ? `${styles.window} ${styles.small}` : styles.window}
      aria-labelledby="rating-modal-title"
      aria-describedby="review-line"
      data-review-step={step}
      onClose={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) pressOutside(); }}
    >
      <header class={styles.head}>
        <MoodLogo stars={look} />
        <div>
          {/* showModal() focuses the first focusable element: the heading takes it, so no star looks picked. */}
          <h3 ref={titleRef} id="rating-modal-title" class={styles.title} tabIndex={-1} autofocus>{title}</h3>
          <p id="review-line" class={styles.line} role={sent ? 'status' : undefined}>{line}</p>
        </div>
      </header>
      <button type="button" class={styles.close} aria-label={messages.reviewClose} onClick={onClose}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3 3 13" /></svg>
      </button>
      {step !== 'hidden' && step !== 'told' && (
        <div class={styles.body}>
          {step === 'stars' && <StarPicker look={look} picked={picked !== null} messages={messages} onLook={(stars) => { if (picked === null) setHover(stars); }} onPick={pick} />}
          {step === 'stars' && lead && <div class={styles.lead} data-rating-lead>{lead}</div>}
          {step === 'reason' && picked && (
            <>
              <StarPicker look={look} picked={false} given={picked} messages={messages} onLook={setHover} onPick={repick} />
              <ReasonForm tool={tool} messages={messages} words={words} problem={problem} onWords={type} onSend={sendReason} />
            </>
          )}
          {(step === 'five' || step === 'again') && (
            <WordsForm
              tool={tool} question={step === 'five' ? messages.reviewFiveQuestion : messages.reviewAgainQuestion}
              place={place} starsLabel={starsLabel} messages={messages} words={words} problem={problem}
              onWords={type} onSend={send}
            />
          )}
          {step === 'shown' && <Note tool={tool} place={place} starsLabel={starsLabel}><p class={styles.written} dir="auto">{words.trim()}</p></Note>}
        </div>
      )}
    </dialog>
  );
}
