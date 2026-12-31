/**
 * Private feedback (PDK-299), the browser half: the technical details filled in for the person, the beacon, and when
 * this device was last invited. Sent only when a person presses Send, only to `/api/report`, never to the analytics address.
 */
import { readBuildCommit } from './errorReport.ts';
import { isFeedbackFact, parseFeedbackEvent, type FeedbackKind, type FeedbackMomentName, type FeedbackTool } from './feedbackSchema.ts';
import { pageFacts } from './pageFacts.ts';
import { sendBeacon } from './reportBeacon.ts';

export interface FeedbackDetails {
  facts: Record<string, string>;
  steps: string[];
}

/** What an error report would say of the device and the page, and the last things done on it. The form shows all of it. */
export function feedbackDetails(): FeedbackDetails {
  const { timeline, ...page } = pageFacts();
  const read = {
    build: readBuildCommit(),
    language: document.documentElement.lang,
    screen: `${window.innerWidth}x${window.innerHeight}`,
    ...page,
  };
  const facts = Object.entries(read).map(([name, value]) => [name, String(value ?? '')] as const);
  return { facts: Object.fromEntries(facts.filter(([name, value]) => isFeedbackFact(name, value))), steps: timeline as string[] };
}

/** Hands one message to `/api/report`; false when it did not go (offline, or the browser refused it), so the form can say so and keep the words. */
export function sendFeedback(tool: FeedbackTool, moment: FeedbackMomentName, kind: FeedbackKind, words: string, { facts, steps }: FeedbackDetails): boolean {
  const said = words.trim();
  // Long words take the room of the oldest steps: the last ones say the most.
  for (const kept of [steps, steps.slice(-10), []]) {
    const event = parseFeedbackEvent({ name: 'feedback', properties: { kind, tool, moment, ...(said ? { words: said } : {}), facts, steps: kept } });
    if (!event) continue;
    const sent = sendBeacon(event);
    // Someone who has just written is not asked to.
    if (sent) {
      rememberInvited(Date.now());
      rememberWrote();
    }
    return sent;
  }
  return false;
}

/** @testSeam */
export const INVITED_AT_KEY = 'pdkef:feedback-invited-at';
const INVITE_GAP_MS = 14 * 24 * 60 * 60 * 1000;

/** Set for good once this device sent a private message. */
const WROTE_KEY = 'pdkef:feedback-sent';

function rememberWrote(): void {
  try {
    localStorage.setItem(WROTE_KEY, '1');
  } catch {
    // expected: blocked storage only means they can be asked again
  }
}

/** Whether this device never sent a private message and was not invited to in the last `gap` milliseconds. Blocked storage reads as no. Asks nothing and remembers nothing. */
export function leftAlone(gap: number, now = Date.now()): boolean {
  try {
    return localStorage.getItem(WROTE_KEY) === null && !(now - Number(localStorage.getItem(INVITED_AT_KEY) ?? NaN) < gap);
  } catch {
    // expected: blocked storage counts as already invited
    return false;
  }
}

/** A person was asked some other way: no invitation follows it for as long as it would follow another. */
export function rememberInvited(now: number): boolean {
  try {
    localStorage.setItem(INVITED_AT_KEY, String(now));
    return true;
  } catch {
    // expected: blocked storage counts as already invited
    return false;
  }
}

/** Says yes at most once in 14 days on this device, and remembers it. Without storage nobody is invited, so nobody is asked twice. */
export function mayInvite(now = Date.now()): boolean {
  try {
    const last = Number(localStorage.getItem(INVITED_AT_KEY) ?? NaN);
    return now - last < INVITE_GAP_MS ? false : rememberInvited(now);
  } catch {
    // expected: blocked storage counts as already invited
    return false;
  }
}
