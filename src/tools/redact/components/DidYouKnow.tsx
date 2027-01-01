import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { mayInvite } from '#lib/telemetry/feedbackReport.ts';
import { everSucceeded } from '#lib/telemetry/success.ts';
import OpeningLogo from '#shell/OpeningLogo.tsx';
import { takeCleared } from '../lib/cleared.ts';
import type { PlainAction } from '../lib/plainActions.ts';
import { isPracticeFile } from '#lib/handoff/practiceFile.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import styles from './DidYouKnow.module.css';
import WhyLeave from './WhyLeave.tsx';

export type CardMoment = 'undo' | 'clear';
export type CardButton = 'learn_more' | 'close';

/** The page has been empty and nobody has touched it for this long. @testSeam */
export const QUIET_MS = 3000;
const SHOWN_KEY = 'pdkef:did-you-know';

/** Says yes once on this device, and remembers it. Without storage never, so nobody is told twice. */
function firstTime(): boolean {
  try {
    if (localStorage.getItem(SHOWN_KEY) !== null) return false;
    localStorage.setItem(SHOWN_KEY, '1');
    return true;
  } catch {
    // expected: blocked storage counts as already shown
    return false;
  }
}

interface Card { after: CardMoment; succeeded: boolean; asks: boolean; erased: boolean }

/** The hoopoe section under the tool, on the English page. The other editions have no video, so no such section. */
const story = () => document.querySelector<HTMLElement>('[data-redact-story]');

/**
 * What a person who takes everything back is told: where their file did not go (Shlomi, 2026-12-31: the worry is that it was
 * sent to a server, or that someone else can see it). It opens a few quiet seconds after the last mark was undone, once per
 * device and only with a mouse, and after Clear, everywhere. For someone who never got a file out of PDkef the thing
 * to do is then to say why, at most once in 14 days (`mayInvite`); someone who did is not asked. It does not offer
 * Clear: the toolbar does, and who undid chose to undo. A card, never a window: the next mark closes it.
 */
export default function DidYouKnow({ file, marks, busy, announce, onDid }: {
  file: File | null;
  marks: number;
  /** A save, a question or full screen is up. */
  busy: boolean;
  /** Says it to a screen reader: the card takes no focus. */
  announce: (message: string) => void;
  onDid: (did: PlainAction) => void;
}) {
  const { didYouKnow: t } = useRedactMessages().clearing;
  const [card, setCard] = useState<Card | null>(null);
  const root = useRef<HTMLElement | null>(null);
  /** They have begun to answer: the card stays until they close it. */
  const answering = useRef(false);

  const clearedTitle = (erased: boolean) => (erased ? t.erasedTitle : t.clearedTitle);
  const open = (after: CardMoment, { practice, erased } = { practice: false, erased: false }) => {
    // Read now, not when the page loaded: another tab may have got a file since.
    const succeeded = everSucceeded();
    const asks = !practice && !succeeded && mayInvite();
    setCard({ after, succeeded, asks, erased });
    const who = succeeded ? 'succeeded' : 'never';
    announce(after === 'clear' ? `${clearedTitle(erased)}. ${t.clearedBody[who]}` : `${t.undone[who].title}. ${t.undone[who].body}`);
    onDid({ action: 'see_did_you_know', after, asks });
  };

  useEffect(() => {
    const cleared = takeCleared();
    if (cleared) open('clear', cleared);
  }, []);

  // The file whose marks were all taken back: a page that never had one says nothing.
  const marked = useRef<File | null>(null);
  useEffect(() => {
    if (marks > 0) marked.current = file;
    setCard((now) => (now && !answering.current && (marks > 0 || (now.after === 'clear') === (file !== null)) ? null : now));
  }, [file, marks]);

  const waiting = file !== null && marks === 0 && !busy && !isPracticeFile(file);
  useEffect(() => {
    if (!waiting || marked.current !== file || !matchMedia('(hover: hover) and (pointer: fine)').matches) return undefined;
    const listening = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // Never beside a window, and never over a pressed mouse: that is the next mark being drawn.
        if (document.querySelector('dialog[open]')) return wait();
        listening.abort();
        if (firstTime()) open('undo');
      }, QUIET_MS);
    };
    // A press may be the start of the next mark; it counts again from its end.
    document.addEventListener('pointerdown', () => clearTimeout(timer), { signal: listening.signal, capture: true });
    for (const name of ['pointerup', 'pointercancel', 'keydown', 'wheel']) document.addEventListener(name, wait, { signal: listening.signal, capture: true, passive: true });
    wait();
    return () => { listening.abort(); clearTimeout(timer); };
  }, [waiting, file]);

  // Under the toolbar, at the tool's own edge. On a phone, and on the empty page after Clear, the sheet places it.
  useLayoutEffect(() => {
    const element = root.current;
    const tool = element?.closest('[data-tool-card]');
    if (card?.after !== 'undo' || !element || !tool) return;
    const box = tool.getBoundingClientRect();
    const under = tool.querySelector('[data-tool-shell]')?.getBoundingClientRect().bottom ?? 0;
    const width = document.documentElement.clientWidth;
    const end = getComputedStyle(element).direction === 'rtl' ? box.left : width - box.right;
    const top = Math.max(84, under + 12);
    element.style.setProperty('--card-top', `${Math.round(top)}px`);
    element.style.setProperty('--card-end', `${Math.max(16, Math.round(end) + 20)}px`);
  }, [card]);

  if (!card) return null;

  const who = card.succeeded ? 'succeeded' : 'never';
  const cleared = card.after === 'clear';
  const tap = (button: CardButton, then?: () => void) => () => {
    onDid({ action: 'tap_did_you_know', after: card.after, button });
    answering.current = false;
    setCard(null);
    then?.();
  };
  return (
    <section ref={root} class={styles.card} aria-labelledby="did-you-know-title" data-did-you-know={card.after}>
      <button type="button" class={styles.close} onClick={tap('close')} aria-label={t.close}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
      </button>
      <div>
        <div class={styles.head}>
          <span class={styles.bird} aria-hidden="true">
            <OpeningLogo size={64} />
            <svg class={styles.shades} viewBox="-86 -86 172 172">
              <path class={styles.arm} d="M-3 -10.6L-19.5 -12.2" />
              <path class={styles.lens} d="M-4.5 -12.4L19.8 -10.2L20.6 .2L17.5 2.2L-.6 .8L-4 -3z" />
              <path class={styles.shine} d="M1.2 -10.2L6.2 -9.7L2.6 -.8L.2 -1L-1.8 -3.2zM8.6 -9.5L10.6 -9.3L7 -.5L5 -.6z" />
            </svg>
            <svg class={styles.badge} viewBox="0 0 16 16"><path d={cleared ? 'M4.5 8.4l2.4 2.4 4.6-5' : 'M8 7.4v4M8 4.7v.1'} /></svg>
          </span>
          <p class={styles.title}>
            <strong id="did-you-know-title">{cleared ? clearedTitle(card.erased) : t.undone[who].title}</strong>
          </p>
        </div>
        <p class={styles.body}>{cleared ? t.clearedBody[who] : t.undone[who].body}</p>
      </div>
      {card.asks && <WhyLeave onTouch={() => { answering.current = true; }} onAnswer={(reasons) => reasons.forEach((reason) => onDid({ action: 'answer_did_you_know', after: card.after, reason }))} />}
      {story() && (
        <div class={styles.foot}>
          <button type="button" class={styles.link} onClick={tap('learn_more', () => story()?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))}>{t.learnMore}</button>
        </div>
      )}
    </section>
  );
}
