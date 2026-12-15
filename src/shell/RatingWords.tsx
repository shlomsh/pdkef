import { useEffect, useRef, useState } from 'preact/hooks';
import { isMeaningfulComment, type RatingTool, type Stars } from '#lib/telemetry/ratingSchema.ts';
import { markWordsKept, reportRatingComment, voteKey, type RatingStorage } from '#lib/telemetry/ratingReport.ts';
import type { ShellMessages } from './shellMessages';
import dialogStyles from './Dialog.module.css';
import styles from './RatingModal.module.css';

export type RatingWordsMessages = Pick<
  ShellMessages,
  | 'ratingWordsLabel' | 'ratingWordsHint' | 'ratingWordsSignature' | 'ratingWordsSigner' | 'ratingWordsPlaceholder' | 'ratingWordsShare'
  | 'ratingWordsAsk' | 'ratingWordsAskYes' | 'ratingWordsAskNo' | 'ratingCommentSend' | 'ratingCommentThanks' | 'ratingSendFailed' | 'ratingWordsUnclear'
>;

/** `idle`: not asked yet. `open`: Send was pressed with the box unticked and the question is showing. `answered`: asked once, never again. */
type Ask = 'idle' | 'open' | 'answered';

/**
 * Optional words after a high rating (SEO-56). The stars have already gone, so leaving sends nothing more.
 * The words stay private unless the person says yes: a tick in the box, or "Yes, show them" when Send with the box
 * unticked asks once (SEO-65). Only a yes puts `share` on the wire. Leaving while the question is open still sends
 * the words, private, since the person already pressed Send; the words are read-only while it is open.
 */
export default function RatingWords({ tool, stars, messages, storage }: { tool: RatingTool; stars: Stars; messages: RatingWordsMessages; storage: RatingStorage | null }) {
  const [words, setWords] = useState('');
  const [share, setShare] = useState(false);
  const [ask, setAsk] = useState<Ask>('idle');
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState(false);
  const [unclear, setUnclear] = useState(false);
  // The words waiting on the answer, so an unmount (Done, Escape, the backdrop) can still send them, private.
  const pending = useRef<string | null>(null);

  // Words sent private are remembered, so a later visit can offer "Show my words" (PDK-143).
  const sendWords = (text: string, withShare: boolean): boolean => {
    const ok = reportRatingComment(tool, stars, text, withShare, voteKey(storage));
    if (ok && !withShare) markWordsKept(storage);
    return ok;
  };

  useEffect(() => () => {
    if (pending.current !== null) sendWords(pending.current, false);
  }, []);

  // Focus the first answer when the question opens, so a keyboard or screen reader lands on it.
  const yesRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { if (ask === 'open') yesRef.current?.focus(); }, [ask]);

  const deliver = (withShare: boolean) => {
    // Tried once: whatever happens, leaving later sends nothing more. A failure keeps the words for a plain Send.
    pending.current = null;
    const ok = sendWords(words, withShare);
    setSent(ok);
    setFailed(!ok);
  };

  const send = (event: Event) => {
    event.preventDefault();
    // Not words: say so and keep the box as it is, before asking anything about showing them.
    if (!isMeaningfulComment(words)) {
      setUnclear(true);
      return;
    }
    if (!share && ask === 'idle') {
      pending.current = words;
      setAsk('open');
      return;
    }
    deliver(share);
  };

  const answer = (yes: boolean) => {
    setShare(yes);
    setAsk('answered');
    deliver(yes);
  };

  if (sent) return <p class={styles.text} role="status">{messages.ratingCommentThanks}</p>;

  return (
    <form class={styles.form} onSubmit={send}>
      <label class={styles.label}>
        {messages.ratingWordsLabel}
        <span class={styles.sub}>{messages.ratingWordsHint}</span>
        <textarea
          class={styles.words}
          name="words"
          rows={2}
          maxLength={500}
          value={words}
          readOnly={ask === 'open'}
          placeholder={messages.ratingWordsPlaceholder}
          onInput={(event) => {
            const value = (event.currentTarget as HTMLTextAreaElement).value;
            setWords(value);
            setFailed(false);
            setUnclear(false);
          }}
        />
      </label>
      <p class={styles.sign}>{messages.ratingWordsSignature} <b>{messages.ratingWordsSigner}</b></p>
      {ask === 'open' ? (
        <div class={styles.ask} role="group" aria-labelledby="rating-words-ask">
          <p id="rating-words-ask" class={styles.askText}>{messages.ratingWordsAsk}</p>
          <div class={styles.askButtons}>
            <button ref={yesRef} type="button" class={`${dialogStyles.button} ${dialogStyles.secondary}`} onClick={() => answer(true)}>{messages.ratingWordsAskYes}</button>
            <button type="button" class={`${dialogStyles.button} ${dialogStyles.secondary}`} onClick={() => answer(false)}>{messages.ratingWordsAskNo}</button>
          </div>
        </div>
      ) : (
        <>
          <label class={styles.consent}>
            <input type="checkbox" name="share" checked={share} onChange={(event) => setShare((event.currentTarget as HTMLInputElement).checked)} />
            <span>{messages.ratingWordsShare}</span>
          </label>
          {unclear && <p class={styles.error} role="alert">{messages.ratingWordsUnclear}</p>}
          {failed && <p class={styles.error} role="alert">{messages.ratingSendFailed}</p>}
          <button type="submit" class={`${dialogStyles.button} ${dialogStyles.secondary} ${styles.send}`} disabled={words.trim() === ''}>{messages.ratingCommentSend}</button>
        </>
      )}
    </form>
  );
}
