/**
 * Events made offline, kept on the device until the connection is back. They hold only what would have
 * been sent and leave the list the moment they are taken. One over a day old is never sent: the next read drops it. Without storage nothing is kept.
 */

interface UnsentEvent {
  event: string;
  timestamp: string;
  [field: string]: unknown;
}

const KEY = 'pdkef:unsent-events';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
/**
 * Browsers refuse beacons past 64 KB waiting at once, so a full list still goes out in one go.
 * @testSeam
 */
export const MAX_UNSENT_CHARS = 50_000;

/** What is kept and less than a day old at `now`. */
function read(now: number): UnsentEvent[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((e) => typeof e?.event === 'string' && now - Date.parse(e.timestamp) < MAX_AGE_MS);
  } catch {
    // expected: blocked storage or a damaged list reads as empty
    return [];
  }
}

/** Adds one event; false when it does not fit or there is no storage. */
export function keepUnsent(event: UnsentEvent): boolean {
  try {
    const text = JSON.stringify([...read(Date.parse(event.timestamp)), event]);
    if (text.length > MAX_UNSENT_CHARS) return false;
    localStorage.setItem(KEY, text);
    return true;
  } catch {
    // expected: blocked or full storage, the event is lost
    return false;
  }
}

/** Empties the list and returns what is still young enough to send, oldest first. */
export function takeUnsent(now: Date): UnsentEvent[] {
  const events = read(now.getTime());
  try {
    localStorage.removeItem(KEY);
    return events;
  } catch {
    // expected: a list that cannot be emptied is not sent, or it would go again every time
    return [];
  }
}
