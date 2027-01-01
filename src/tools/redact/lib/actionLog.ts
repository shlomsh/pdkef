/**
 * Sends what a person does in Redact (plainActions.ts) as `tool_action`: under the browser's id, with the document's beside
 * it, stamped with the moment it happened. Facts wait a moment and go together, in the background; nothing waits for them.
 */
import { sendTogether, sendToSink } from '#lib/telemetry/analyticsSink.ts';
import { browserId } from '#lib/telemetry/browserTrail.ts';
import type { TrailIds } from './documentTrail.ts';
import { iosVersion } from './iosVersion.ts';
import type { PlainAction } from './plainActions.ts';

/** How long a fact waits for the next ones, so a burst of edits is one request. */
const WAIT_MS = 2000;
/** One request stays far below the 64 KB a browser takes in a beacon. */
const MAX_TOGETHER = 50;
/** Only against a runaway loop: no real page load comes near it. @testSeam */
export const MAX_ACTIONS = 1000;

interface Waiting { file: File; at: Date; properties: Record<string, unknown> }

export interface ActionLog {
  /** The person did this in this file, which has this many marks now. */
  note(file: File, action: PlainAction, marks: number): void;
  /** The person did this, whether or not a file ever opens: it goes at once, with no document. */
  noteWithoutFile(action: PlainAction): Promise<void>;
  /** The ids of an open file are made, some time after it opened: what waited for them can go. */
  know(file: File, ids: TrailIds): void;
  /** Hands over all that can go; call it inside `sendTogether`. `last`: the page is about to go, so offline too, to the list kept on the device. */
  flush(last?: boolean): void;
}

export function createActionLog(): ActionLog {
  const ids = new WeakMap<File, TrailIds>();
  // Read when something is done, as this also runs where there is no browser. Only iPhones and iPads tell a true version.
  const always = () => {
    const ios = iosVersion(navigator);
    return { tool: 'redact', ...(ios && { ios_version: ios }) };
  };
  let waiting: Waiting[] = [];
  let noted = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const send = (most: number) => {
    const ready = waiting.filter(({ file }) => ids.has(file)).slice(0, most);
    waiting = waiting.filter((one) => !ready.includes(one));
    for (const { file, at, properties } of ready) {
      const { browser, document } = ids.get(file)!;
      // No place is looked up from the connection.
      sendToSink({ name: 'tool_action', properties: { ...properties, document, $geoip_disable: true } }, at, browser);
    }
  };
  // Offline they wait here: the list kept on the device is short, and what it is for must not be crowded out.
  const offline = () => navigator.onLine === false;
  const canGo = () => waiting.some(({ file }) => ids.has(file));
  const soon = () => {
    if (offline()) return window.addEventListener('online', soon, { once: true });
    timer ??= setTimeout(() => {
      timer = undefined;
      if (!offline()) sendTogether(() => send(MAX_TOGETHER));
      if (canGo()) soon();
    }, WAIT_MS);
  };

  return {
    note(file, action, marks) {
      if (noted >= MAX_ACTIONS) return;
      noted += 1;
      // `order` settles two facts of the same millisecond.
      waiting.push({ file, at: new Date(), properties: { ...always(), ...action, marks, order: noted } });
      if (ids.has(file)) soon();
    },
    async noteWithoutFile(action) {
      if (noted >= MAX_ACTIONS) return;
      noted += 1;
      const properties = { ...always(), ...action, marks: 0, order: noted, $geoip_disable: true };
      const at = new Date();
      try {
        sendToSink({ name: 'tool_action', properties }, at, await browserId());
      } catch {
        // expected: a browser that cannot make the id is not counted
      }
    },
    know(file, made) {
      ids.set(file, made);
      if (canGo()) soon();
    },
    flush: (last = false) => { if (last || !offline()) send(MAX_TOGETHER); },
  };
}
