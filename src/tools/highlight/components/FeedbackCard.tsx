import { useEffect, useRef, useState } from 'preact/hooks';
import MoodLogo from '#shell/MoodLogo.tsx';
import RatingModal from '#shell/RatingModal.tsx';
import { GITHUB_REPO_URL, ReviewAsk } from '#shell/RatingPrompt.tsx';
import ReviewWindow, { MOOD_MS, StarPicker } from '#shell/ReviewWindow.tsx';
import { leftAlone, rememberInvited } from '#lib/telemetry/feedbackReport.ts';
import { CARD_ASK_GAP_MS, markAsked, rate, shouldAskInCard } from '#lib/telemetry/ratingReport.ts';
import type { Stars } from '#lib/telemetry/ratingSchema.ts';
import { useFeedbackMoment } from '../hooks/useFeedbackMoment.ts';
import { reportFeedbackCard, type FeedbackCardFact } from '../lib/feedbackCardEvent.ts';
import { useHighlightMessages, useHighlightShellMessages } from '../state/highlightMessagesContext.tsx';
import styles from './FeedbackCard.module.css';

const TOOL = 'highlight-pdf';
/** Scrolled this far, the person is reading on; less is a hand settling on the mouse. */
const READ_ON_PX = 200;

const say = (fact: FeedbackCardFact) => void reportFeedbackCard(fact); // reason: it never rejects

/** Says yes, and remembers it, on a device that never gave feedback and passed over no request in the last week, in any tool. Without storage never. */
function mayAsk(): boolean {
  const now = Date.now();
  // leftAlone first: it is the one that answers no where storage is blocked.
  if (!leftAlone(CARD_ASK_GAP_MS, now) || !shouldAskInCard(localStorage, now)) return false;
  markAsked(localStorage, now);
  return rememberInvited(now);
}

/** Tells when the person goes on with the work instead: a press or a key outside the card, or a real scroll. */
function onCarryOn(card: () => HTMLElement | null, then: () => void): () => void {
  const listening = new AbortController();
  const options = { signal: listening.signal, capture: true, passive: true };
  const outside = (event: Event) => { if (!card()?.contains(event.target as Node)) then(); };
  document.addEventListener('pointerdown', outside, options);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') then();
    // Tab is the way to the card.
    else if (!['Tab', 'Shift'].includes(event.key)) outside(event);
  }, options);
  const from = new Map<EventTarget, number>();
  document.addEventListener('scroll', ({ target }) => {
    if (!target) return;
    const top = target === document ? window.scrollY : (target as Element).scrollTop;
    if (!from.has(target)) from.set(target, top);
    else if (Math.abs(top - from.get(target)!) > READ_ON_PX) then();
  }, options);
  return () => listening.abort();
}

/**
 * PDK-310: Highlight is mostly read in and rarely downloaded from, so the question after a download reaches few. At a pause
 * (useFeedbackMoment.ts) this asks for stars in a corner, over nothing the person needs, takes no focus, and goes when they
 * go on. After the stars it is the same as in Redact: a few words for five, what went wrong for fewer.
 */
export default function FeedbackCard({ file, made, announce }: {
  file: File | null;
  made: number;
  /** Says it to a screen reader: the card takes no focus. */
  announce: (message: string) => void;
}) {
  const t = useHighlightMessages();
  const shell = useHighlightShellMessages();
  const root = useRef<HTMLElement | null>(null);
  const [step, setStep] = useState<'hidden' | 'card' | 'after'>('hidden');
  const [look, setLook] = useState<Stars | null>(null);
  const [picked, setPicked] = useState<Stars | null>(null);

  useFeedbackMoment(file, made, () => {
    if (step !== 'hidden' || !mayAsk()) return;
    setStep('card');
    announce(`${t.feedbackCardTitle} ${shell.reviewAskSub}`);
    say({ action: 'see', made });
  });

  const leave = (how: 'close' | 'carry_on') => {
    say({ action: 'leave', how });
    setStep('hidden');
  };
  const asking = step === 'card' && picked === null;
  useEffect(() => (asking ? onCarryOn(() => root.current, () => leave('carry_on')) : undefined), [asking]);

  useEffect(() => {
    if (picked === null) return undefined;
    const timer = setTimeout(() => setStep('after'), MOOD_MS);
    return () => clearTimeout(timer);
  }, [picked]);

  const pick = (stars: Stars) => {
    if (picked !== null) return;
    say({ action: 'leave', how: 'stars' });
    if (stars === 5) rate(localStorage, TOOL, stars);
    setLook(stars);
    setPicked(stars);
  };

  if (step === 'hidden') return null;
  if (step === 'after') {
    const close = () => setStep('hidden');
    return (
      <ReviewAsk
        Window={ReviewWindow} tool={TOOL} from="five" given={picked === 5 ? null : picked} messages={shell} storage={localStorage}
        reasonModal={(low) => <RatingModal tool={TOOL} messages={shell} storage={localStorage} githubUrl={GITHUB_REPO_URL} onClose={close} low={low} />}
        onDid={(did) => { if (did.action === 'send_review') say({ action: 'send_words', hidden: did.hidden }); }} onClose={close}
      />
    );
  }
  return (
    <section ref={root} class={styles.card} aria-labelledby="feedback-card-title" data-feedback-card>
      <div class={styles.head}>
        <MoodLogo stars={look} />
        <p class={styles.words}>
          <strong id="feedback-card-title">{t.feedbackCardTitle}</strong>
          {shell.reviewAskSub}
        </p>
      </div>
      <button type="button" class={styles.close} aria-label={shell.reviewClose} onClick={() => leave('close')}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3 3 13" /></svg>
      </button>
      <div class={styles.stars}>
        <StarPicker look={look} picked={picked !== null} messages={shell} onLook={(stars) => { if (picked === null) setLook(stars); }} onPick={pick} />
      </div>
    </section>
  );
}
