import type { ComponentChild, ComponentChildren, ComponentProps } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import FeedbackLink from './feedback/FeedbackLink.tsx';
import styles from './RatingPrompt.module.css';
import { onAction } from '#lib/telemetry/actionTrail.ts';
import { hasRated, markAsked, rate as sendRating, reportRatingComment, shouldAsk, shouldAskForWords, voteKey, type RatingStorage } from '#lib/telemetry/ratingReport.ts';
import { reportToolLifecycleEvent } from '#lib/telemetry/productAnalytics.ts';
import type { RatingTool, Stars } from '#lib/telemetry/ratingSchema.ts';
import { isMeaningfulComment, STARS } from '#lib/telemetry/ratingSchema.ts';
import { englishShellMessages, type ShellMessages } from './shellMessages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import RatingModal, { type LowRating, type RatingChange, type RatingModalMessages } from './RatingModal.tsx';
import { STAR_PATH } from './RatingStars.tsx';
import type ReviewWindow from './ReviewWindow.tsx';
import type { ReviewDid, ReviewStart, ReviewWindowMessages } from './ReviewWindow.tsx';
import RatingVotedLine, { type VotedLineMessages } from './RatingVotedLine.tsx';

type RatingMessages = Pick<
  ShellMessages,
  'ratingQuestion' | 'ratingThanksHigh' | 'ratingShare' | 'ratingShareCopied' | 'ratingStarGithub' | 'ratingThanksLow' | 'ratingTellMe' | 'ratingStarOne' | 'ratingStarOther' | 'ratingCommentLabel' | 'ratingCommentSend' | 'ratingCommentThanks'
> &
  VotedLineMessages &
  RatingModalMessages &
  ReviewWindowMessages;

/** These tools ask in a dialog right after the download; every other tool keeps the quiet inline row. */
const MODAL_TOOLS: ReadonlySet<RatingTool> = new Set<RatingTool>(['redact', 'sign', 'highlight-pdf', 'merge', 'scan-to-pdf']);

// Same value as GITHUB_REPO_URL in src/data/organizationSchema.js; src/shell does not import src/data.
export const GITHUB_REPO_URL = 'https://github.com/shlomsh/pdkef';
const SHOW_DELAY_MS = 1500;
const FOLLOW_UP_SETTLE_MS = 500;

function localStore(): RatingStorage | null {
  try {
    return localStorage;
  } catch {
    // expected: blocked storage, nobody is asked
    return null;
  }
}

/**
 * How the person last took the result on this page, or null: a download, or a completed share (tools call
 * `recordAction('share')` only once the share sheet reports it shared). In iPhone Safari the page stays
 * after Download; in a page opened inside another app the PDF still replaces it, so there Share PDF is
 * the moment the ask can actually be seen.
 */
export function useTaken(): 'download' | 'share' | null {
  const [taken, setTaken] = useState<'download' | 'share' | null>(null);
  useEffect(() => onAction((name) => { if (name === 'download' || name === 'share') setTaken(name); }), []);
  return taken;
}

export const useDownloaded = (): boolean => useTaken() !== null;

/** Runs `then` once nothing was pressed or scrolled for a moment, so a dialog never opens in the middle of a drag or a word. Returns the way to call it off. */
function onceQuiet(then: () => void): () => void {
  const listening = new AbortController();
  const stop = () => {
    clearTimeout(timer);
    listening.abort();
  };
  const run = () => {
    stop();
    then();
  };
  const down = new Set<number>();
  let timer = setTimeout(run, SHOW_DELAY_MS);
  const again = () => {
    clearTimeout(timer);
    if (down.size === 0) timer = setTimeout(run, SHOW_DELAY_MS);
  };
  const options = { capture: true, signal: listening.signal };
  window.addEventListener('pointerdown', ({ pointerId }) => { down.add(pointerId); again(); }, options);
  for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, ({ pointerId }) => { down.delete(pointerId); again(); }, options);
  // A finger that scrolls is reported as cancelled while still down; the scrolling itself says it goes on.
  for (const type of ['keydown', 'scroll']) window.addEventListener(type, again, options);
  return stop;
}

function pageUrl(): string {
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href');
  return canonical || location.origin + location.pathname;
}

type Phase = 'hidden' | 'asking' | 'words' | 'high' | 'low' | 'voted' | 'closed';

/** What a finished file brings on this device: the stars, a request for words, the quiet line, or nothing. An ask is remembered here. */
function nextPhase(tool: RatingTool, store: RatingStorage | null, reviews: boolean): 'asking' | 'words' | 'voted' | null {
  const now = Date.now();
  const words = reviews && shouldAskForWords(store, now);
  if (hasRated(store) && !words) return 'voted';
  if (!words && !shouldAsk(store, tool, now)) return null;
  markAsked(store, now);
  return words ? 'words' : 'asking';
}

type ShareState = 'idle' | 'copied' | 'link';

// The live phase per tool for this page load. A host may move one <RatingPrompt> between tree positions
// (an unmount and a fresh mount); markAsked is already written by then, so without this the ask is lost.
const livePhase = new Map<RatingTool, Phase>();
// The stars tapped, kept the same way so a comment after such a move still carries them.
const liveStars = new Map<RatingTool, Stars>();
const liveCommented = new Set<RatingTool>();
export function resetRatingPromptForTests(): void {
  livePhase.clear();
  liveStars.clear();
  liveCommented.clear();
}

/** The quiet inline row after a rating: a few words, sent once. Words that are not words stay in the box with a hint. */
function CommentForm({ tool, stars, messages, settling, onSent }: {
  tool: RatingTool; stars: Stars | null; messages: RatingMessages; settling: (event: Event) => boolean; onSent: () => void;
}) {
  const [unclear, setUnclear] = useState(false);
  const onSubmit = (event: Event) => {
    event.preventDefault();
    const input = (event.currentTarget as HTMLFormElement).elements.namedItem('comment') as HTMLInputElement;
    if (stars === null || input.value.trim() === '') return;
    if (!isMeaningfulComment(input.value)) {
      setUnclear(true);
      return;
    }
    // Not sent (too long once encoded, or no beacon): the form stays, so the words are not silently lost.
    if (reportRatingComment(tool, stars, input.value, false, voteKey(localStore()))) onSent();
  };
  return (
    <form class={styles.comment} onSubmit={onSubmit}>
      <input class={styles.commentInput} name="comment" type="text" maxLength={500} aria-label={messages.ratingCommentLabel} placeholder={messages.ratingCommentLabel} onInput={() => setUnclear(false)} />
      <button type="submit" class={`${styles.link} ${styles.action}`} onClick={settling}>{messages.ratingCommentSend}</button>
      {unclear && <p class={styles.error} role="alert">{messages.ratingWordsUnclear}</p>}
    </form>
  );
}

/** The review window, and the reason dialog that takes over from it for one to four stars. `given`: such stars picked before it opened, so it starts at the reason. */
export function ReviewAsk({ Window, from, given = null, reasonModal, ...props }: { Window: typeof ReviewWindow; from: ReviewStart; given?: Stars | null; reasonModal: (low: LowRating) => ComponentChild } & Omit<ComponentProps<typeof ReviewWindow>, 'start' | 'onLow'>) {
  const [start, setStart] = useState(from);
  const [low, setLow] = useState<Stars | null>(given);
  const [reason, setReason] = useState('');
  if (low === null) return <Window {...props} start={start} onLow={setLow} />;
  const back = (to: ReviewStart, typed = '') => {
    setStart(to);
    setReason(typed);
    setLow(null);
  };
  return <>{reasonModal({ stars: low, words: reason, onBack: (typed) => back('stars', typed), onFive: () => back('five') })}</>;
}

/**
 * SEO-46: a quiet support ask under a finished download. Appears ~1.5s after the first download
 * on a device not asked in the last 14 days; one tap sends `{tool, stars}`, remembers it, and
 * swaps the content inside the same fixed-height row. Never modal, never takes focus.
 */
export default function RatingPrompt({ tool, downloaded, messages = englishShellMessages, lead, review, onReview }: {
  tool: RatingTool;
  downloaded: boolean;
  messages?: RatingMessages;
  /** What the tool says of the saved file, in the review window only. */
  lead?: ComponentChildren;
  /** The review window (PDK-303), handed in by a tool that asks in it, so no other page carries it. It also asks earlier five-star voters for a few words. */
  review?: typeof ReviewWindow;
  /** Told what happened in the review window. */
  onReview?: (did: ReviewDid) => void;
}) {
  const [phase, setPhaseState] = useState<Phase>(() => (downloaded ? livePhase.get(tool) : undefined) ?? 'hidden');
  const setPhase = (next: Phase) => {
    livePhase.set(tool, next);
    setPhaseState(next);
  };
  const [stars, setStars] = useState<Stars | null>(() => liveStars.get(tool) ?? null);
  const [commented, setCommented] = useState(() => liveCommented.has(tool));
  const [share, setShare] = useState<ShareState>('idle');
  // When the follow-up was swapped in. On iPhone the same tap that rated was also delivered to the
  // link that took the star's place, so for a moment the follow-up ignores activation.
  const swappedAt = useRef(0);
  const settling = (event: Event): boolean => {
    if (Date.now() - swappedAt.current >= FOLLOW_UP_SETTLE_MS) return false;
    event.preventDefault();
    return true;
  };
  useEffect(() => {
    if (!downloaded || phase !== 'hidden') return;
    return onceQuiet(() => {
      const next = nextPhase(tool, localStore(), !!review);
      if (next === null) return;
      setPhase(next);
      if (next === 'asking') reportToolLifecycleEvent('rating_asked', tool);
      if (next !== 'voted' && review) onReview?.({ action: 'see_review_window', asks: next === 'words' ? 'words' : 'stars' });
    });
  }, [downloaded, tool]);

  if (phase === 'hidden' || phase === 'closed') return null;

  const rate = (stars: Stars) => {
    sendRating(localStore(), tool, stars);
    swappedAt.current = Date.now();
    liveStars.set(tool, stars);
    setStars(stars);
    setPhase(stars >= 4 ? 'high' : 'low');
  };

  const onShare = async (event: Event) => {
    if (settling(event)) return;
    const url = pageUrl();
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: document.title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setShare('copied');
      setTimeout(() => setShare('idle'), 2500);
    } catch {
      // expected: a dismissed share sheet rejects with AbortError; with no share and no clipboard we offer a plain link
      if (typeof navigator.share !== 'function') setShare('link');
    }
  };

  const modal = (onClose: () => void, { change, low }: { change?: RatingChange; low?: LowRating } = {}) => (
    <RatingModal
      tool={tool}
      messages={messages}
      storage={localStore()}
      githubUrl={GITHUB_REPO_URL}
      share={{ state: share, link: pageUrl(), onShare }}
      onClose={onClose}
      change={change}
      low={low}
    />
  );

  if (phase === 'voted') return <RatingVotedLine messages={messages} storage={localStore()} changeModal={(change, onClose) => modal(onClose, { change })} />;

  const close = () => setPhase('closed');

  if (review) {
    return (
      <ReviewAsk
        Window={review} tool={tool} from={phase === 'words' ? 'again' : 'stars'} messages={messages} storage={localStore()} lead={lead}
        reasonModal={(low) => modal(close, { low })} onDid={onReview} onClose={close}
      />
    );
  }

  if (MODAL_TOOLS.has(tool)) return modal(close);

  const commentForm = commented ? (
    <p class={styles.text} role="status">{messages.ratingCommentThanks}</p>
  ) : (
    <CommentForm tool={tool} stars={stars} messages={messages} settling={settling} onSent={() => { liveCommented.add(tool); setCommented(true); }} />
  );

  return (
    <div class={`${styles.rating} ${phase === 'asking' ? '' : styles.followUp}`} role="group" aria-label={messages.ratingQuestion}>
      {phase === 'asking' ? (
        <>
          <p class={styles.text}>{messages.ratingQuestion}</p>
          <div class={styles.stars}>
            {STARS.map((n) => (
              <button
                key={n}
                type="button"
                class={styles.star}
                aria-label={n === 1 ? messages.ratingStarOne : formatMessage(messages.ratingStarOther, { count: String(n) })}
                onClick={() => rate(n)}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
                  <path d={STAR_PATH} />
                </svg>
              </button>
            ))}
          </div>
        </>
      ) : phase === 'high' ? (
        <>
          <p class={styles.text} role="status">{messages.ratingThanksHigh}</p>
          {/* Two separate targets, never adjacent inline text: on a phone a thumb landed on the wrong one. */}
          <div class={styles.actions}>
            {share === 'link' ? (
              <a class={`${styles.link} ${styles.action}`} href={pageUrl()} onClick={settling}>{messages.ratingShare}</a>
            ) : (
              <button type="button" class={`${styles.link} ${styles.action}`} onClick={onShare}>
                {share === 'copied' ? messages.ratingShareCopied : messages.ratingShare}
              </button>
            )}
            <a class={`${styles.link} ${styles.action}`} href={GITHUB_REPO_URL} onClick={settling} target="_blank" rel="noopener noreferrer">{messages.ratingStarGithub}</a>
          </div>
          {commentForm}
        </>
      ) : (
        <>
          <p class={styles.text} role="status">
            {messages.ratingThanksLow}{' '}
            <FeedbackLink tool={tool} moment="button" kind="problem" className={styles.link} ignore={settling}>{messages.ratingTellMe}</FeedbackLink>
          </p>
          {commentForm}
        </>
      )}
    </div>
  );
}
