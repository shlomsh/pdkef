import type { ComponentChild } from 'preact';
import { useState } from 'preact/hooks';
import styles from './RatingPrompt.module.css';
import { clearWordsKept, ownStars, ownVote, reportRatingChange, type RatingStorage } from '#lib/telemetry/ratingReport.ts';
import { STARS, type Stars } from '#lib/telemetry/ratingSchema.ts';
import { formatMessage } from '#lib/text/formatMessage.ts';
import type { ShellMessages } from './shellMessages';
import type { RatingChange } from './RatingModal.tsx';

export type VotedLineMessages = Pick<
  ShellMessages,
  'ratingStarOne' | 'ratingStarOther' | 'ratingVotedLead' | 'ratingVotedTailHigh' | 'ratingVotedTailLow' | 'ratingVotedUnknown' | 'ratingChange' | 'ratingShowWords' | 'ratingWordsNowShown' | 'ratingChangeFailed'
>;

const STAR_PATH = 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.6l6.1-.8z';

function MiniStars({ messages, stars }: { messages: VotedLineMessages; stars: Stars }) {
  const label = stars === 1 ? messages.ratingStarOne : formatMessage(messages.ratingStarOther, { count: String(stars) });
  return (
    <span class={styles.mini} role="img" aria-label={label}>
      {STARS.map((n) => (
        <svg key={n} data-filled={n <= stars ? 'true' : undefined} width="15" height="15" viewBox="0 0 24 24" stroke-linejoin="round" aria-hidden="true">
          <path d={STAR_PATH} />
        </svg>
      ))}
    </span>
  );
}

/**
 * One quiet line for a device that already rated: its own stars, thanked. Never asks again.
 * PDK-143: a vote cast with a key (read from storage, never fetched) may be changed here: "Change" under 5 stars,
 * "Show my words" at 5 stars whose words were kept private. `changeModal` renders the dialog, so the host owns share state.
 */
export default function RatingVotedLine({
  messages,
  storage,
  changeModal,
}: {
  messages: VotedLineMessages;
  storage: RatingStorage | null;
  changeModal: (change: RatingChange, onClose: () => void) => ComponentChild;
}) {
  const [changing, setChanging] = useState(false);
  const [shown, setShown] = useState(false);
  const [failed, setFailed] = useState(false);
  const vote = ownVote(storage);
  const stars = vote?.stars ?? ownStars(storage);
  if (stars === null) return <p class={styles.voted} role="note">{messages.ratingVotedUnknown}</p>;
  if (shown) return <p class={styles.voted} role="note">{messages.ratingWordsNowShown}</p>;

  const showWords = () => {
    if (vote === null) return;
    // Not sent (offline): say so and keep the link, so it can be tried again.
    if (!reportRatingChange(vote.tool, vote.key, { share: true })) {
      setFailed(true);
      return;
    }
    clearWordsKept(storage);
    setShown(true);
  };

  return (
    <>
      <p class={styles.voted} role="note">
        {messages.ratingVotedLead} <MiniStars messages={messages} stars={stars} />
        {stars === 5 ? messages.ratingVotedTailHigh : messages.ratingVotedTailLow}
        {vote !== null && stars < 5 && (
          <button type="button" class={`${styles.link} ${styles.voteAction}`} onClick={() => setChanging(true)}>{messages.ratingChange}</button>
        )}
        {vote !== null && stars === 5 && vote.wordsKept && (
          <button type="button" class={`${styles.link} ${styles.voteAction}`} onClick={showWords}>{messages.ratingShowWords}</button>
        )}
      </p>
      {failed && <p class={styles.voted} role="alert">{messages.ratingChangeFailed}</p>}
      {changing && vote !== null && changeModal({ key: vote.key, tool: vote.tool, stars: vote.stars }, () => setChanging(false))}
    </>
  );
}
