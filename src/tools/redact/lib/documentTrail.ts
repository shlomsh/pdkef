/**
 * PDK-281: what happened to one document, over every tab and visit it took, so the analytics host can work out how many
 * documents get done. Apart from the usage events, which stay one id per page load.
 *
 * Two ids go out, both hashes made here with a random secret that never leaves the browser: the document's (the secret and
 * the fingerprint of its contents) and the browser's (the secret alone). The same file gives another hash in another
 * browser, and nobody without the secret can test a guess at the file. The secret, and with it both ids, lasts
 * `TRAIL_DAYS` from the day it was made and is then replaced; clearing the site's data ends it sooner.
 *
 * `tool_document` is sent as the document, `tool_browser` as the browser, so the host's own funnels count documents and its
 * own retention counts browsers. Never sent: the fingerprint, the secret, a file name, a word, a page or a place.
 */
import { sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { FILE_SOURCES, MARK_BANDS, MARK_KINDS, SINCES, type FileSource, type MarkBand, type MarkKind, type Since } from '#lib/telemetry/usageEventSchema.ts';
import { MARK_WAYS, type MarkWay } from './usedMarks.ts';
import { WORDS_BANDS, type WordsBand } from './wordsBand.ts';

const KEY = 'pdkef:trail';
const DAY_MS = 864e5;
/** @testSeam */
export const TRAIL_DAYS = 90;
/** Whole seconds in view on one report: a page left open all day says an hour. */
const MAX_SEEN = 3600;
/** @testSeam */
export const MAX_TRAIL_EVENTS = 30;

export interface TrailIds {
  document: string;
  browser: string;
}

/** What a stage says beside its name. `left` and `finished` say the seconds in view since the last report. */
export type TrailStage =
  | { stage: 'opened' }
  | { stage: 'used'; kind: Exclude<MarkKind, 'mixed'>; way?: MarkWay; repeated?: true }
  | { stage: 'read'; words: WordsBand }
  | { stage: 'pressed' }
  | { stage: 'left'; seen: number; marks: MarkBand }
  | { stage: 'finished'; seen: number };

interface TrailContext {
  source?: FileSource;
  since?: Since;
}

let sent = 0;
let pageSecret: string | undefined;

/** @testSeam */
export function resetTrailForTests(): void {
  sent = 0;
  pageSecret = undefined;
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** This browser's secret, made anew when there is none, it is too old or it is damaged. Without storage it lasts for the page load. */
function secret(now: number): string {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (/^[0-9a-f]{32}$/.test(kept?.secret) && kept.made <= now && now - kept.made < TRAIL_DAYS * DAY_MS) return kept.secret;
  } catch {
    // expected: blocked storage or a damaged value is the same as none
  }
  const made = hex(crypto.getRandomValues(new Uint8Array(16)));
  try {
    localStorage.setItem(KEY, JSON.stringify({ secret: made, made: now }));
    return made;
  } catch {
    // expected: blocked or full storage, the ids last for this page load
    return (pageSecret ??= made);
  }
}

const hash = async (text: string): Promise<string> => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))).slice(0, 32);

/** The two ids for the document with this fingerprint, or null where the browser cannot make them. */
export async function trailIds(fingerprint: string, now = Date.now()): Promise<TrailIds | null> {
  try {
    const own = secret(now);
    const [document, browser] = await Promise.all([hash(`document ${own} ${fingerprint}`), hash(`browser ${own}`)]);
    return { document, browser };
  } catch {
    // expected: a page without Web Crypto (plain http) counts nothing
    return null;
  }
}

/** The properties of a stage, each off its list or in its shape, and nothing else; null when one is not. */
function checked(step: TrailStage, { source, since }: TrailContext): Record<string, unknown> | null {
  const props: Record<string, unknown> = { tool: 'redact', stage: step.stage };
  if (source) {
    if (!FILE_SOURCES.includes(source)) return null;
    props.source = source;
  }
  if (since) {
    if (!SINCES.includes(since)) return null;
    props.since = since;
  }
  if (step.stage === 'used') {
    if (!MARK_KINDS.includes(step.kind)) return null;
    props.kind = step.kind;
    if (step.way) {
      if (!MARK_WAYS.includes(step.way)) return null;
      props.way = step.way;
    }
    props.repeated = step.repeated === true;
  }
  if (step.stage === 'read') {
    if (!WORDS_BANDS.includes(step.words)) return null;
    props.words = step.words;
  }
  if (step.stage === 'left') {
    if (!MARK_BANDS.includes(step.marks)) return null;
    props.marks = step.marks;
  }
  if (step.stage === 'left' || step.stage === 'finished') {
    if (!Number.isFinite(step.seen)) return null;
    props.seen = Math.min(MAX_SEEN, Math.max(0, Math.round(step.seen)));
  }
  return props;
}

/** Sends one stage by beacon, in the background; never throws and never more than the page's cap. False when it was not sent. */
export function reportTrail(ids: TrailIds, step: TrailStage, context: TrailContext): boolean {
  try {
    const props = checked(step, context);
    if (!props || sent >= MAX_TRAIL_EVENTS) return false;
    // Neither event asks the host to look up a place from the connection.
    const send = (name: string, as: string, more = {}) => sendToSink({ name, properties: { ...props, ...more, $geoip_disable: true } }, undefined, as);
    if (!send('tool_document', ids.document)) return false;
    sent += 1;
    // The browser's side of it: that a document was opened or finished, and which, so a return with another one can be told.
    if (step.stage === 'opened' || step.stage === 'finished') send('tool_browser', ids.browser, { document: ids.document });
    return true;
  } catch {
    // expected: analytics must never alter the document workflow
    return false;
  }
}
