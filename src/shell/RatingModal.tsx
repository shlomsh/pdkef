import { useEffect, useRef, useState } from 'preact/hooks';
import type { RatingTool, Stars, VoteKey } from '#lib/telemetry/ratingSchema.ts';
import { STARS } from '#lib/telemetry/ratingSchema.ts';
import { markRated, reportRatingChange, type RatingStorage } from '#lib/telemetry/ratingReport.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { ShellMessages } from './shellMessages';
import { useModalDialog } from './useModalDialog.ts';
import RatingWords, { type RatingWordsMessages } from './RatingWords.tsx';
import dialogStyles from './Dialog.module.css';
import { STAR_PATH } from './RatingStars.tsx';
import styles from './RatingModal.module.css';

export type RatingModalMessages = Pick<
  ShellMessages,
  | 'ratingModalTitle' | 'ratingModalIntro' | 'ratingNotNow' | 'ratingChangeFailed' | 'ratingThanksTitle' | 'ratingThanksHighModal' | 'ratingShareLead' | 'ratingThanksLowModal' | 'ratingDone'
  | 'ratingShare' | 'ratingShareCopied' | 'ratingStarGithub' | 'ratingStarOne' | 'ratingStarOther'
> & RatingWordsMessages;

/** PDK-143: the vote this browser already cast, being changed from the quiet line on a later visit. */
export interface RatingChange {
  key: VoteKey;
  tool: RatingTool;
  stars: Stars;
}

/** The vote's stars filled in over the ask, so the stars are the first thing to press and not the text, and a line if the change did not go through. */
function PickStep({ messages, stars, failed, starLabel, onPick }: {
  messages: RatingModalMessages; stars: Stars; failed: boolean; starLabel: (n: number) => string; onPick: (n: Stars) => void;
}) {
  return (
    <>
      <div class={styles.stars}>
        {STARS.map((n) => (
          <button
            key={n}
            type="button"
            class={styles.star}
            aria-label={starLabel(n)}
            aria-pressed={n === stars}
            data-filled={n <= stars ? 'true' : undefined}
            onClick={() => onPick(n)}
          >
            <svg width="46" height="46" viewBox="0 0 24 24" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
              <path d={STAR_PATH} />
            </svg>
          </button>
        ))}
      </div>
      <p class={styles.text}>{messages.ratingModalIntro}</p>
      {failed && <p class={styles.error} role="alert">{messages.ratingChangeFailed}</p>}
    </>
  );
}

/**
 * PDK-143: changing an earlier vote, as a modal. A first vote is asked for in the review window or RatingPrompt's inline row.
 * Its stars are shown, and a different pick sends one change and goes straight to the thanks, which for five may take words too.
 * Not now, Escape and the backdrop all leave without sending anything.
 * `showModal()` through useModalDialog, so it also shows over a fullscreen editor.
 */
export default function RatingModal({ change, messages, storage, githubUrl, share, onClose }: {
  change: RatingChange;
  messages: RatingModalMessages;
  storage: RatingStorage | null;
  githubUrl: string;
  /** Telling others, offered beside the five-star thanks. */
  share: { state: 'idle' | 'copied' | 'link'; link: string; onShare: (event: Event) => void };
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  /** The new stars, once sent. */
  const [changed, setChanged] = useState<Stars | null>(null);
  const [failed, setFailed] = useState(false);
  useModalDialog(dialogRef, true, onClose, { escape: 'cancel' });

  const pick = (n: Stars) => {
    if (n === change.stars) return;
    // Not sent (offline): say so and leave the device as it was, so it never shows stars the server does not have.
    if (!reportRatingChange(change.tool, change.key, { stars: n })) {
      setFailed(true);
      return;
    }
    markRated(storage, change.tool, n, change.key);
    setChanged(n);
  };

  // Typed words not sent yet: a press on the backdrop must not lose them. Escape and the buttons still leave.
  const unsent = useRef(false);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  // The pressed star is gone on the next step: focus goes to its title, not to the page behind.
  useEffect(() => { if (changed) titleRef.current?.focus(); }, [changed]);

  const starLabel = (n: number) => (n === 1 ? messages.ratingStarOne : formatMessage(messages.ratingStarOther, { count: String(n) }));
  const thanks = changed === 5 ? messages.ratingThanksHighModal : messages.ratingThanksTitle;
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
        <h3 ref={titleRef} id="rating-modal-title" class={styles.title} tabIndex={-1} autofocus>{changed ? thanks : messages.ratingModalTitle}</h3>
      </div>
      {changed === 5 ? (
        <RatingWords
          tool={change.tool} stars={changed} starsLabel={starLabel(5)} messages={messages} storage={storage} onClose={onClose}
          onUnsent={(waiting) => { unsent.current = waiting; }}
          shareLine={(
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
            {changed
              ? <p class={styles.text} role="status">{messages.ratingThanksLowModal}</p>
              : <PickStep messages={messages} stars={change.stars} failed={failed} starLabel={starLabel} onPick={pick} />}
          </div>
          <div class={dialogStyles.footer}>
            {changed
              ? <button type="button" class={`${dialogStyles.button} ${dialogStyles.primary}`} onClick={onClose}>{messages.ratingDone}</button>
              : <button type="button" class={styles.leave} onClick={onClose}>{messages.ratingNotNow}</button>}
          </div>
        </>
      )}
    </dialog>
  );
}
