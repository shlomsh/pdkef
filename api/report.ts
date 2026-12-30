// Vercel Function: stores anonymous star ratings and private feedback in Upstash Redis, and nothing else. Feedback
// (PDK-299) goes in a list of its own, under its own caps, with no country or region. For ratings, a permanent count
// per tool and star under rating:<tool> (SEO-46), a record of each with the country and region Vercel
// reports and an optional comment (SEO-48), changes of a vote (PDK-143), all under one daily cap and a
// smaller one per sender (PDK-197). Any other body, including usage and maintenance events or error reports
// from a tab on an older build, is ignored without a store call. The second request-time component after middleware.ts; Astro itself
// stays output 'static' with no adapter, so this is a plain function under api/. It never sees a PDF byte.
//
// Shape: Vercel's documented Web-standard form for non-Next projects, one
// exported function per HTTP method (`export function POST(request: Request)`).
//
// Always 204, whatever happens, so the endpoint can never block or break a
// tool. No IP is stored (only the country and region Vercel names), no user agent, no time finer than the
// day. The per-sender count reads the IP and keeps it in memory only. Nothing from
// the request is logged.
import {
  REPORT_BYTE_LIMIT,
  parseRatingChangeEvent,
  parseRatingCommentEvent,
  parseRatingEvent,
} from '../src/lib/telemetry/ratingSchema.js';
import { parseFeedbackEvent, type FeedbackEvent } from '../src/lib/telemetry/feedbackSchema.js';
import { FEEDBACK_DAILY_CAP, feedbackEntryCommands, feedbackTotalKey } from '../src/site-lib/feedbackStore.js';
import {
  RATING_DAILY_CAP,
  RATING_ENTRIES_KEY,
  dayKey,
  ratingChangeCommands,
  ratingCommands,
  ratingEntryCommands,
  ratingGeo,
  ratingTotalKey,
  readEnv,
  voteKeyHash,
  withDayExpiry,
  type Command,
} from '../src/site-lib/ratingStore.js';
import { createSenderLimit, senderOf } from '../src/site-lib/senderLimit.js';

// No @types/node in this repo; the function runtime provides process.env.
declare const process: { env: Record<string, string | undefined> };

const NO_CONTENT = () => new Response(null, { status: 204 });

async function pipeline(
  store: { url: string; token: string },
  commands: Command[],
): Promise<{ result?: unknown }[]> {
  const res = await fetch(`${store.url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${store.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error('store');
  return (await res.json()) as { result?: unknown }[];
}

/**
 * Counts one message against a cap, and answers the day's total so far or null when it may not be filed. The day the
 * cap was last reached is kept per warm instance: past it, a flood of forged messages costs no store calls at all.
 */
function createDailyCap(cap: number, totalKey: (day: string) => string) {
  let cappedDay = '';
  const senderMayFile = createSenderLimit();
  return async (request: Request, store: { url: string; token: string }, day: string): Promise<number | null> => {
    if (day === cappedDay) return null;
    // Before the day's total, so what a noisy sender sends past its limit takes nothing from everyone else's.
    if (!senderMayFile(senderOf(request.headers), day)) return null;
    const [total] = await pipeline(store, [['INCR', totalKey(day)]]);
    if (typeof total?.result !== 'number') return null;
    if (total.result <= cap) return total.result;
    cappedDay = day;
    return null;
  };
}
const countRating = createDailyCap(RATING_DAILY_CAP, ratingTotalKey);
const countFeedback = createDailyCap(FEEDBACK_DAILY_CAP, feedbackTotalKey);

async function fileFeedback(event: FeedbackEvent, request: Request, store: { url: string; token: string }, day: string): Promise<void> {
  const total = await countFeedback(request, store, day);
  if (total !== null) await pipeline(store, withDayExpiry(feedbackTotalKey(day), total, feedbackEntryCommands(event, day)));
}

/** The body as feedback or one of the three rating shapes, or null for anything else (oversize and bad JSON included). */
async function readEvent(request: Request) {
  if (Number(request.headers.get('content-length') ?? 0) > REPORT_BYTE_LIMIT) return null;
  const body = await request.text();
  if (body.length > REPORT_BYTE_LIMIT) return null;
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    // expected: bad JSON is neither, and is ignored like any other body
    return null;
  }
  return parseRatingEvent(json) ?? parseRatingCommentEvent(json) ?? parseRatingChangeEvent(json) ?? parseFeedbackEvent(json);
}

export async function POST(request: Request): Promise<Response> {
  try {
    const event = await readEvent(request);
    const store = readEnv(process.env);
    if (!event || !store) return NO_CONTENT();

    const day = dayKey(new Date());
    if (event.name === 'feedback') {
      await fileFeedback(event, request, store, day);
      return NO_CONTENT();
    }
    const total = await countRating(request, store, day);
    if (total === null) return NO_CONTENT();

    let counting: Command[];
    if (event.name === 'tool_rating_change') {
      const k = await voteKeyHash(event.properties.key);
      const [entries] = await pipeline(store, [['LRANGE', RATING_ENTRIES_KEY, 0, -1]]);
      counting = ratingChangeCommands(Array.isArray(entries?.result) ? entries.result : [], k, event.properties);
    } else {
      const { key } = event.properties;
      const k = key ? await voteKeyHash(key) : undefined;
      const entry = ratingEntryCommands(event, ratingGeo(request.headers), day, k);
      counting = event.name === 'tool_rating' ? [...ratingCommands(event), ...entry] : entry;
    }
    await pipeline(store, withDayExpiry(ratingTotalKey(day), total, counting));
  } catch {
    // expected: a beacon has nobody to answer to; the log line is the record and the client always gets 204
    console.error('report: dropped');
  }
  return NO_CONTENT();
}

export function GET(): Response {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}
export const PUT = GET;
export const PATCH = GET;
export const DELETE = GET;
