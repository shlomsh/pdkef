// Vercel Function: stores anonymous star ratings in Upstash Redis, and nothing else. A permanent count
// per tool and star under rating:<tool> (SEO-46), a record of each with the country and region Vercel
// reports and an optional comment (SEO-48), changes of a vote (PDK-143), and words sent from inside a tool with only the tool and the day, all under one daily cap and a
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
import { parseWordsEvent } from '../src/lib/telemetry/wordsSchema.js';
import {
  RATING_DAILY_CAP,
  RATING_ENTRIES_KEY,
  dayKey,
  ratingCapCommands,
  ratingChangeCommands,
  ratingCommands,
  ratingEntryCommands,
  ratingGeo,
  ratingTotalKey,
  readEnv,
  voteKeyHash,
  withDayExpiry,
  wordsCommands,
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

// The day the cap was last reached, per warm instance: past it, a flood of
// forged votes costs no store calls at all.
let cappedDay = '';
const senderMayFile = createSenderLimit();

/** The body as one of the three rating shapes or a person's words, or null for anything else (oversize and bad JSON included). */
async function readRating(request: Request) {
  if (Number(request.headers.get('content-length') ?? 0) > REPORT_BYTE_LIMIT) return null;
  const body = await request.text();
  if (body.length > REPORT_BYTE_LIMIT) return null;
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    // expected: bad JSON is not a rating, and is ignored like any other body
    return null;
  }
  return parseRatingEvent(json) ?? parseRatingCommentEvent(json) ?? parseRatingChangeEvent(json) ?? parseWordsEvent(json);
}

export async function POST(request: Request): Promise<Response> {
  try {
    const event = await readRating(request);
    const store = readEnv(process.env);
    if (!event || !store) return NO_CONTENT();

    const day = dayKey(new Date());
    if (day === cappedDay) return NO_CONTENT();
    // Before the day's total, so what a noisy sender sends past its limit takes nothing from everyone else's.
    if (!senderMayFile(senderOf(request.headers), day)) return NO_CONTENT();
    const [total] = await pipeline(store, ratingCapCommands(day));
    if (typeof total?.result !== 'number') return NO_CONTENT();
    if (total.result > RATING_DAILY_CAP) {
      cappedDay = day;
      return NO_CONTENT();
    }

    let counting: Command[];
    if (event.name === 'tool_rating_change') {
      const k = await voteKeyHash(event.properties.key);
      const [entries] = await pipeline(store, [['LRANGE', RATING_ENTRIES_KEY, 0, -1]]);
      counting = ratingChangeCommands(Array.isArray(entries?.result) ? entries.result : [], k, event.properties);
    } else if (event.name === 'tool_words') {
      counting = wordsCommands(event, day);
    } else {
      const { key } = event.properties;
      const k = key ? await voteKeyHash(key) : undefined;
      const entry = ratingEntryCommands(event, ratingGeo(request.headers), day, k);
      counting = event.name === 'tool_rating' ? [...ratingCommands(event), ...entry] : entry;
    }
    await pipeline(store, withDayExpiry(ratingTotalKey(day), total.result, counting));
  } catch {
    // expected: a beacon has nobody to answer to; the log line is the record and the client always gets 204
    console.error('rating: dropped');
  }
  return NO_CONTENT();
}

export function GET(): Response {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}
export const PUT = GET;
export const PATCH = GET;
export const DELETE = GET;
