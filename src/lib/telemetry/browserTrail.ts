/**
 * What one browser did over many page loads, so the analytics host can count people per day and per week, and the documents
 * worked on in each tool. Every other usage event has an id made for one page load and cannot tell either.
 *
 * The ids are hashes made here with a random secret that never leaves the browser: the browser's (the secret alone) and a
 * document's (the secret and the fingerprint of its contents). The same file gives another hash in another browser, and
 * nobody without the secret can test a guess at the file. The secret, and with it every id, lasts `TRAIL_DAYS` from the day
 * it was made and is then replaced; clearing the site's data ends it sooner. Clearing a file in a tool replaces the
 * secret too (`forgetDocuments`), so nobody can match what was sent to that file again; the browser's own id is then kept as it
 * was, so it stays the same one.
 *
 * Never sent: the fingerprint, the secret, a file name, a word, which page of a document, or a place. Redact says more of a
 * document, under the same secret, in events of its own (its documentTrail.ts).
 */
import { sendToSink } from './analyticsSink.ts';
import { firstScreen } from './firstScreen.ts';
import { pageSettled } from './pagePerformance.ts';
import { ANALYTICS_TOOLS, FILE_SOURCES, type AnalyticsTool, type FileSource } from './usageEventSchema.ts';
import { visitSource } from './visitSource.ts';

const KEY = 'pdkef:trail';
const DAY_MS = 864e5;
/** @testSeam */
export const TRAIL_DAYS = 90;
/** What is read of each end of a file to know it again: enough to tell files apart, little enough to cost nothing. */
const END_BYTES = 65536;
/** @testSeam */
export const MAX_OPENED = 30;

let pageSecret: string | undefined;
/** The tool and document pairs already said in this page load. */
const said = new Set<string>();

/** @testSeam */
export function resetBrowserTrailForTests(): void {
  pageSecret = undefined;
  said.clear();
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const random = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const SECRET = /^[0-9a-f]{32}$/;

/** What is kept, while it is whole and not too old. `browser`, its id from before, is there once a file was cleared. */
function kept(now: number): { secret: string; made: number; browser?: string } | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return SECRET.test(value?.secret) && value.made <= now && now - value.made < TRAIL_DAYS * DAY_MS ? value : null;
  } catch {
    // expected: blocked storage or a damaged value is the same as none
    return null;
  }
}

/** This browser's secret, made anew when there is none, it is too old or it is damaged. Without storage it lasts for the page load. */
function secret(now: number): string {
  const known = kept(now);
  if (known) return known.secret;
  const made = random();
  try {
    localStorage.setItem(KEY, JSON.stringify({ secret: made, made: now }));
    return made;
  } catch {
    // expected: blocked or full storage, the ids last for this page load
    return (pageSecret ??= made);
  }
}

const digest = async (data: BufferSource): Promise<string> => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
const hash = async (text: string): Promise<string> => (await digest(new TextEncoder().encode(text))).slice(0, 32);

/** This browser's id. Rejects where the browser cannot make one (plain http has no Web Crypto). */
export const browserId = async (now = Date.now()): Promise<string> => {
  const own = secret(now);
  return kept(now)?.browser ?? hash(`browser ${own}`);
};

/** The id, in this browser alone, of the document with this fingerprint. Rejects as `browserId` does. */
export const documentId = (fingerprint: string, now = Date.now()): Promise<string> => hash(`document ${secret(now)} ${fingerprint}`);

/** A person cleared a file: from now on every document gets a new id, and what was sent under the old ones can be matched to nothing. */
export async function forgetDocuments(now = Date.now()): Promise<void> {
  const known = kept(now);
  if (!known) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ secret: random(), made: known.made, browser: await browserId(now) }));
  } catch {
    // expected: full storage or no Web Crypto; without any secret the old ids match nothing either
    try { localStorage.removeItem(KEY); } catch { /* expected: blocked storage holds nothing */ }
  }
}

/** The same for the same contents under any name: its size and its two ends, never the whole file, so a big one costs no more than a small one. */
async function endsOf(file: Blob): Promise<string> {
  const ends = new Blob([file.slice(0, END_BYTES), file.slice(Math.max(END_BYTES, file.size - END_BYTES))]);
  return `ends:${file.size}:${await digest(await ends.arrayBuffer())}`;
}

// No place is looked up from the connection for these.
const send = (id: string, properties: Record<string, unknown>) => sendToSink({ name: 'tool_visitor', properties: { ...properties, $geoip_disable: true } }, undefined, id);

/**
 * This browser opened a tool, and how its visit began. The home page says nothing here: what it shares with the tools loads on every page with an
 * island (`ui` in astro.config.mjs), which has no room for this file. Goes out once the page has settled; never throws.
 */
export async function reportBrowserSeen(tool: AnalyticsTool): Promise<void> {
  try {
    await pageSettled();
    send(await browserId(), { tool, stage: 'viewed', ...firstScreen(), ...visitSource() });
  } catch {
    // expected: a browser that cannot make the id is not counted
  }
}

/**
 * This browser has a document open in a tool, said once per page load for each. A list tool gives the first file of its list.
 * Nothing waits for it, and it never throws.
 */
export async function reportDocumentOpened(tool: AnalyticsTool, file: Blob, source?: FileSource): Promise<void> {
  try {
    if (!ANALYTICS_TOOLS.includes(tool) || (source && !FILE_SOURCES.includes(source))) return;
    const document = await documentId(await endsOf(file));
    const pair = `${tool} ${document}`;
    if (said.has(pair) || said.size >= MAX_OPENED) return;
    said.add(pair);
    send(await browserId(), { tool, stage: 'opened', ...(source ? { source } : {}), document });
  } catch {
    // expected: a file that can no longer be read, or a browser that cannot make the ids, is not counted
  }
}
