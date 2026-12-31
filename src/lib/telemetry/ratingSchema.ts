/**
 * Star ratings on the wire (SEO-46): the one schema shared by the browser that sends a rating
 * (`ratingReport.ts`) and `api/report.ts`, which files it under the tool, permanently.
 *
 * What travels is `{name: 'tool_rating', properties: {tool, stars}}`: a tool off the list below and
 * a whole number from 1 to 5. A person may then add a few words of their own (SEO-48), which must read as words (`isMeaningfulComment`), sent once as
 * `{name: 'tool_rating_comment', properties: {tool, stars, comment}}`. Nothing else: no file, no build,
 * no time. The server adds the request's country and region; the browser never sends a location.
 * Since PDK-143 both may carry the browser's random vote `key`, and `tool_rating_change` changes that vote later.
 */

// The one import is `toolIds.js` (ARCH-38), itself import-free: `api/report.ts` loads this file in the
// deployed function, where Vercel compiles each file on its own and keeps import paths as written. A `./x.ts`
// import works in every local check and fails every request in production (`npm run test:function-imports`).
import { TOOL_IDS, type ToolId } from '../app/toolIds.js';

/** The same tools as `ANALYTICS_TOOLS`: the registry's ids (src/lib/app/toolIds.ts). */
export const RATING_TOOLS = TOOL_IDS;
export type RatingTool = ToolId;

export const STARS = [1, 2, 3, 4, 5] as const;
export type Stars = (typeof STARS)[number];

/**
 * PDK-143: a random 32-hex code a browser makes when it first votes and keeps on the device, so the same browser can
 * change that vote later. It identifies a vote, never a person; the server keeps only a hash of it (`ratingStore.ts`).
 */
export type VoteKey = string;
const VOTE_KEY = /^[0-9a-f]{32}$/;
export const isVoteKey = (v: unknown): v is VoteKey => typeof v === 'string' && VOTE_KEY.test(v);

export interface RatingEvent {
  readonly name: 'tool_rating';
  readonly properties: { readonly tool: RatingTool; readonly stars: Stars; readonly key?: VoteKey };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const sameKeys = (v: object, keys: string[]) => {
  const actual = Object.keys(v).sort();
  return actual.length === keys.length && keys.every((k, i) => k === actual[i]);
};

const isTool = (v: unknown): v is RatingTool => typeof v === 'string' && (RATING_TOOLS as readonly string[]).includes(v);
const isStars = (v: unknown): v is Stars => (STARS as readonly unknown[]).includes(v);

/** Accepts exactly `{name: 'tool_rating', properties: {tool, stars, key?}}` and nothing else. */
export function parseRatingEvent(value: unknown): RatingEvent | null {
  if (!isObject(value) || !sameKeys(value, ['name', 'properties']) || value.name !== 'tool_rating') return null;
  const p = value.properties;
  if (!isObject(p)) return null;
  const keyed = 'key' in p;
  if (!sameKeys(p, keyed ? ['key', 'stars', 'tool'] : ['stars', 'tool']) || (keyed && !isVoteKey(p.key))) return null;
  if (!isTool(p.tool) || !isStars(p.stars)) return null;
  return Object.freeze({
    name: 'tool_rating' as const,
    properties: Object.freeze({ tool: p.tool, stars: p.stars, ...(keyed ? { key: p.key as VoteKey } : {}) }),
  });
}

const DENSE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const KEYBOARD_ROW = /asdf|sdfg|dfgh|qwer|wert|erty|zxcv|xcvb|hjkl/i;
/** Six consonants in a row: "hjkhjkhk" fails, "strengths" (five) passes. */
const NO_VOWELS = /[bcdfghjklmnpqrstvwxz]{6,}/i;
/**
 * A comment has to look like words (on top of its 500 character limit): a regex cannot judge
 * meaning, so this only turns away what is plainly not text, such as "d", "Hhhhhhh", "asdfgh" or a lone emoji. Anything
 * that reads as words passes, in any script ("nice", "מעולה", "很好用"), and approving a note stays a person's call.
 * Keyboard rows and the no-vowel rule are Latin-only on purpose; the letter counts work for every script.
 * @testSeam
 */
export function isMeaningfulComment(raw: string): boolean {
  // "soooooo" counts as "soo" and "Hhhhhhh" as "Hh": a long run of one letter is one stretched letter, not many.
  const text = raw.normalize('NFKC').trim().replace(/(\p{L})\1{2,}/giu, '$1$1');
  const letters = text.match(/\p{L}/gu) ?? [];
  // One Han, kana or Hangul character carries a word's worth, so "很好" (very good) is enough where Latin needs four letters.
  const dense = letters.filter((c) => DENSE_SCRIPT.test(c)).length;
  if (letters.length + dense < 4) return false;
  if (new Set(letters.map((c) => c.toLowerCase())).size < (dense > 0 ? 2 : 3)) return false;
  return !KEYBOARD_ROW.test(text) && !NO_VOWELS.test(text);
}

/**
 * A comment is trimmed and kept at 1 to 500 characters (SEO-48).
 * @testSeam
 */
export const MAX_COMMENT_LENGTH = 500;
/** The largest body the endpoint reads. */
export const REPORT_BYTE_LIMIT = 4096;

export interface RatingCommentEvent {
  readonly name: 'tool_rating_comment';
  /** `share` is present, and true, only when the words may be shown: "Send and show them" (SEO-56), or Redact's review window with "Please don't show this on the site" left empty (PDK-303). */
  readonly properties: { readonly tool: RatingTool; readonly stars: Stars; readonly comment: string; readonly share?: true; readonly key?: VoteKey };
}

/** Accepts exactly `{name: 'tool_rating_comment', properties: {tool, stars, comment, share?, key?}}`, the comment trimmed, `share` only ever true. */
export function parseRatingCommentEvent(value: unknown): RatingCommentEvent | null {
  if (!isObject(value) || !sameKeys(value, ['name', 'properties']) || value.name !== 'tool_rating_comment') return null;
  const p = value.properties;
  if (!isObject(p) || typeof p.comment !== 'string') return null;
  const shared = 'share' in p;
  const keyed = 'key' in p;
  const expected = ['comment', ...(keyed ? ['key'] : []), ...(shared ? ['share'] : []), 'stars', 'tool'];
  if (!sameKeys(p, expected) || (shared && p.share !== true)) return null;
  const rating = parseRatingEvent({ name: 'tool_rating', properties: { tool: p.tool, stars: p.stars, ...(keyed ? { key: p.key } : {}) } });
  const comment = p.comment.trim();
  if (!rating || [...comment].length > MAX_COMMENT_LENGTH || !isMeaningfulComment(comment)) return null;
  const { key, ...rated } = rating.properties;
  const event = Object.freeze({
    name: 'tool_rating_comment' as const,
    properties: Object.freeze({ ...rated, comment, ...(shared ? { share: true as const } : {}), ...(key ? { key } : {}) }),
  });
  // A short comment can still encode past the limit (control characters take 6 bytes each); refuse it here,
  // where the browser can still tell, rather than have the endpoint drop it as oversize.
  return new TextEncoder().encode(JSON.stringify(event)).length > REPORT_BYTE_LIMIT ? null : event;
}

/**
 * PDK-143: a later change to a vote from the browser that cast it, found by its key. New stars, a yes to showing
 * words that were kept private, or both. The server ignores a key it has no vote for.
 */
export interface RatingChangeEvent {
  readonly name: 'tool_rating_change';
  readonly properties: { readonly tool: RatingTool; readonly key: VoteKey; readonly stars?: Stars; readonly share?: true };
}

/** Accepts exactly `{name: 'tool_rating_change', properties: {tool, key, stars?, share?}}` with at least one of stars and share. */
export function parseRatingChangeEvent(value: unknown): RatingChangeEvent | null {
  if (!isObject(value) || !sameKeys(value, ['name', 'properties']) || value.name !== 'tool_rating_change') return null;
  const p = value.properties;
  if (!isObject(p)) return null;
  const starred = 'stars' in p;
  const shared = 'share' in p;
  if (!starred && !shared) return null;
  if (!sameKeys(p, ['key', ...(shared ? ['share'] : []), ...(starred ? ['stars'] : []), 'tool'])) return null;
  if (!isTool(p.tool) || !isVoteKey(p.key) || (starred && !isStars(p.stars)) || (shared && p.share !== true)) return null;
  return Object.freeze({
    name: 'tool_rating_change' as const,
    properties: Object.freeze({ tool: p.tool, key: p.key, ...(starred ? { stars: p.stars as Stars } : {}), ...(shared ? { share: true as const } : {}) }),
  });
}
