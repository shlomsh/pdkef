/**
 * Star ratings (SEO-46), the browser half: the once-per-device marker and the beacon.
 * The markers are pure over an injected storage (`RatingPrompt.tsx` is the thin view); stars tapped offline wait in localStorage.
 * Payload is `{tool, stars}` and nothing else, plus an optional short `comment` sent as its own event (see ratingSchema.ts).
 */
import { sendBeacon } from './reportBeacon.ts';
import { isVoteKey, parseRatingChangeEvent, parseRatingCommentEvent, parseRatingEvent, RATING_TOOLS, type RatingTool, type Stars, type VoteKey } from './ratingSchema.ts';
import { ASKED_AT_KEY } from './success.ts';
import { isSendable } from './unsentEvents.ts';

export type RatingStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** @testSeam */
export const ratedKey = (tool: RatingTool): string => `pdkef:rated:${tool}`;

/** @testSeam */
export const RATING_ASK_GAP_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * The stars this device gave, app-wide (one rating, not one per tool).
 * @testSeam
 */
export const MY_STARS_KEY = 'pdkef:my-stars';

/** True once this device rated anything: the stars key, or a legacy per-tool marker. Blocked storage is false. */
export function hasRated(storage: RatingStorage | null): boolean {
  try {
    if (storage === null) return false;
    return storage.getItem(MY_STARS_KEY) !== null || RATING_TOOLS.some((t) => storage.getItem(ratedKey(t)) !== null);
  } catch {
    // expected: blocked storage has nothing to read
    return false;
  }
}

/** The stars this device gave, or null when unknown (legacy marker only, garbage, blocked storage). */
export function ownStars(storage: RatingStorage | null): Stars | null {
  try {
    const n = Number(storage?.getItem(MY_STARS_KEY));
    return Number.isInteger(n) && n >= 1 && n <= 5 ? (n as Stars) : null;
  } catch {
    // expected: blocked storage has nothing to read
    return null;
  }
}

/**
 * True only on a device that can remember the answer, has never rated (any tool), and has not been
 * shown any rating prompt in the last 14 days. A garbage asked-at value counts as absent.
 */
export function shouldAsk(storage: RatingStorage | null, _tool: RatingTool, now: number): boolean {
  return !hasRated(storage) && quietLongEnough(storage, now);
}

/**
 * True on a device that gave five stars and never sent any words (any tool), once 14 days have passed since a rating window was
 * last shown on it, that one included. Anyone who wrote once is never asked for words again.
 */
export function shouldAskForWords(storage: RatingStorage | null, now: number): boolean {
  return ownStars(storage) === 5 && !hasWritten(storage) && quietLongEnough(storage, now);
}

/** A request that interrupts nothing still leaves a person alone for a week after any request they passed over (Shlomi, 2026-12-31). @testSeam */
export const CARD_ASK_GAP_MS = 7 * 24 * 60 * 60 * 1000;

/** True on a device that never rated (any tool) and was shown no rating prompt in the last week: who is asked in the middle of the work (Highlight's card, PDK-310). */
export function shouldAskInCard(storage: RatingStorage | null, now: number): boolean {
  return !hasRated(storage) && quietLongEnough(storage, now, CARD_ASK_GAP_MS);
}

function quietLongEnough(storage: RatingStorage | null, now: number, gap = RATING_ASK_GAP_MS): boolean {
  try {
    if (storage === null) return false;
    const askedAt = Number(storage.getItem(ASKED_AT_KEY));
    const valid = storage.getItem(ASKED_AT_KEY) !== null && Number.isFinite(askedAt);
    return !valid || now - askedAt >= gap;
  } catch {
    // expected: blocked storage counts as already asked, so nobody is asked twice
    return false;
  }
}

/** Call when the prompt is shown: ignoring it counts as asked. */
export function markAsked(storage: RatingStorage | null, now: number): void {
  try {
    storage?.setItem(ASKED_AT_KEY, String(now));
  } catch {
    // expected: blocked storage only means the question can come back on a later visit
  }
}

/** PDK-143: this browser's random vote key, the tool it voted on, and whether it kept its words private. */
const VOTE_KEY_KEY = 'pdkef:my-vote-key';
const VOTE_TOOL_KEY = 'pdkef:my-vote-tool';
const WORDS_KEPT_KEY = 'pdkef:my-words-kept';
/** Set once this browser sent any words with a rating, shown or not. Words sent before 2027 left only `WORDS_KEPT_KEY`, and only when private. */
const WROTE_KEY = 'pdkef:my-words-sent';

/** Whether this browser ever sent words with a rating. Blocked storage reads as yes: nobody is asked over and over. */
function hasWritten(storage: RatingStorage | null): boolean {
  try {
    return storage === null || storage.getItem(WROTE_KEY) !== null || storage.getItem(WORDS_KEPT_KEY) !== null;
  } catch {
    // expected: blocked storage has nothing to read
    return true;
  }
}

function markWritten(): void {
  try {
    localStorage.setItem(WROTE_KEY, '1');
  } catch {
    // expected: blocked storage only means the request for words can come back
  }
}

/** The stored vote key; made (16 random bytes as hex) and stored on first use. Undefined when storage is null or blocked. */
export function voteKey(storage: RatingStorage | null): VoteKey | undefined {
  try {
    if (storage === null) return undefined;
    const stored = storage.getItem(VOTE_KEY_KEY);
    if (isVoteKey(stored)) return stored;
    const key = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    storage.setItem(VOTE_KEY_KEY, key);
    return key;
  } catch {
    // expected: blocked storage means a vote without a key, which just cannot be changed later
    return undefined;
  }
}

/** Remember that this browser's words were sent private, and from which tool, so a later visit can offer to show them. */
export function markWordsKept(storage: RatingStorage | null, tool: RatingTool): void {
  try {
    storage?.setItem(WORDS_KEPT_KEY, tool);
  } catch {
    // expected: blocked storage only means no "Show my words" link later
  }
}

export function clearWordsKept(storage: RatingStorage | null): void {
  try {
    storage?.setItem(WROTE_KEY, '1');
    storage?.removeItem(WORDS_KEPT_KEY);
  } catch {
    // expected: blocked storage has nothing to clear
  }
}

const isRatingTool = (v: unknown): v is RatingTool => (RATING_TOOLS as readonly unknown[]).includes(v);

/** This browser's own vote, with the tool its private words were sent from (not always the tool it voted on; an old mark says only that they were), or null unless the key, a valid tool and the stars are all present (a legacy vote has no key). */
export function ownVote(storage: RatingStorage | null): { tool: RatingTool; key: VoteKey; stars: Stars; wordsKept: RatingTool | null } | null {
  try {
    const key = storage?.getItem(VOTE_KEY_KEY);
    const tool = storage?.getItem(VOTE_TOOL_KEY);
    const stars = ownStars(storage);
    if (!isVoteKey(key) || stars === null || !isRatingTool(tool)) return null;
    const kept = storage?.getItem(WORDS_KEPT_KEY);
    return { tool, key, stars, wordsKept: isRatingTool(kept) ? kept : kept === '1' ? tool : null };
  } catch {
    // expected: blocked storage has nothing to read
    return null;
  }
}

export function markRated(storage: RatingStorage | null, tool: RatingTool, stars: Stars, key?: VoteKey): void {
  try {
    storage?.setItem(ratedKey(tool), '1');
    storage?.setItem(MY_STARS_KEY, String(stars));
    if (key !== undefined) storage?.setItem(VOTE_TOOL_KEY, tool);
  } catch {
    // expected: blocked storage only means the question can come back on a later visit
  }
}

/** PDK-288: stars tapped offline, each `{at, event}`, waiting for the connection. */
const UNSENT_KEY = 'pdkef:unsent-ratings';
const MAX_UNSENT = 10;

interface KeptRating {
  at: number;
  event: object;
}

/** Takes the list out of storage, so it cannot go twice; empty when blocked or damaged. */
function takeKept(): KeptRating[] {
  try {
    const text = localStorage.getItem(UNSENT_KEY);
    localStorage.removeItem(UNSENT_KEY);
    const list: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(list) ? (list as KeptRating[]) : [];
  } catch {
    // expected: a damaged list is gone, a blocked one reads as empty
    return [];
  }
}

function keepRating(kept: KeptRating): void {
  const list = [...takeKept(), kept].slice(-MAX_UNSENT);
  try {
    localStorage.setItem(UNSENT_KEY, JSON.stringify(list));
  } catch {
    // expected: blocked or full storage, the rating is lost
  }
}

/** Sends what was kept offline, once; one from the future or over a week old is dropped. Never throws. */
function sendKeptRatings(): void {
  if (!navigator.onLine) return;
  for (const kept of takeKept()) {
    const event = isSendable(kept?.at) ? parseRatingEvent(kept.event) : null;
    if (event && !sendBeacon(event)) keepRating({ at: kept.at, event });
  }
}

// Every tool page loads this file, rating UI shown or not, so this is the "later visit".
if (typeof window !== 'undefined') {
  window.addEventListener('online', sendKeptRatings);
  sendKeptRatings();
}

/** Hands one rating to `/api/report` by beacon; false when invalid or not sent (offline, it is kept and sent later). Never throws. @testSeam */
export function reportRating(tool: RatingTool, stars: Stars, key?: VoteKey): boolean {
  const event = parseRatingEvent({ name: 'tool_rating', properties: { tool, stars, ...(key ? { key } : {}) } });
  if (event === null) return false;
  const sent = sendBeacon(event);
  if (!sent && !navigator.onLine) keepRating({ at: Date.now(), event });
  return sent;
}

/** Hands the optional comment to `/api/report` by beacon; false when invalid (empty, too long) or not sent. Never throws. `share` is the person's OK to show it. */
export function reportRatingComment(tool: RatingTool, stars: Stars, comment: string, share = false, key?: VoteKey): boolean {
  const event = parseRatingCommentEvent({ name: 'tool_rating_comment', properties: { tool, stars, comment, ...(key ? { key } : {}), ...(share ? { share } : {}) } });
  const sent = event !== null && sendBeacon(event);
  if (sent) markWritten();
  return sent;
}

/** One rating, sent and remembered on this device under its vote key. */
export function rate(storage: RatingStorage | null, tool: RatingTool, stars: Stars): void {
  const key = voteKey(storage);
  reportRating(tool, stars, key);
  markRated(storage, tool, stars, key);
}

/** PDK-143: changes this browser's own vote (new stars, or a yes to showing its kept words) by beacon; false when invalid or not sent. Never throws. */
export function reportRatingChange(tool: RatingTool, key: VoteKey, change: { stars?: Stars; share?: true }): boolean {
  const event = parseRatingChangeEvent({ name: 'tool_rating_change', properties: { tool, key, ...change } });
  return event !== null && sendBeacon(event);
}
