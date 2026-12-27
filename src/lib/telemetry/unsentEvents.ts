/**
 * Events made offline, kept on the device until the connection is back. They hold only what would have
 * been sent and leave the list the moment they are taken. One dated in the future or over a week old is never sent: the next read drops it. Without storage nothing is kept.
 */

interface UnsentEvent {
  event: string;
  timestamp: string;
  [field: string]: unknown;
}

const KEY = 'pdkef:unsent-events';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Whether something that happened at `atMs` may still be sent: not in the future, not over a week old. */
export const isSendable = (atMs: number, nowMs = Date.now()): boolean => nowMs - atMs >= 0 && nowMs - atMs <= MAX_AGE_MS;
/**
 * Browsers refuse beacons past 64 KB waiting at once, so a full list still goes out in one go.
 * @testSeam
 */
export const MAX_UNSENT_CHARS = 50_000;

/** What is kept and may still be sent by the clock now. */
function read(): UnsentEvent[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((e) => typeof e?.event === 'string' && isSendable(Date.parse(e.timestamp)));
  } catch {
    // expected: blocked storage or a damaged list reads as empty
    return [];
  }
}

/** Adds one event; false when it does not fit or there is no storage. */
export function keepUnsent(event: UnsentEvent): boolean {
  try {
    const text = JSON.stringify([...read(), event]);
    if (text.length > MAX_UNSENT_CHARS) return false;
    localStorage.setItem(KEY, text);
    return true;
  } catch {
    // expected: blocked or full storage, the event is lost
    return false;
  }
}

/** Empties the list and returns what is may still be sent, oldest first. */
export function takeUnsent(): UnsentEvent[] {
  const events = read();
  try {
    localStorage.removeItem(KEY);
    return events;
  } catch {
    // expected: a list that cannot be emptied is not sent, or it would go again every time
    return [];
  }
}
