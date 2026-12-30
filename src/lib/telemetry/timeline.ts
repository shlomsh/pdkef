/**
 * The chain of events an error report carries: what the person did, what the page did and what failed before,
 * in one ordered line with the second each happened, counted from page load. Every entry is a name our own code wrote
 * (a closed action or step name, a tool event, or `Name@step` of an earlier failure): never a file name, a value
 * or text. Kept in memory for the life of the page; only an error report and the private feedback
 * form, which shows it first, read it.
 */
const MAX_EVENTS = 40;
const NAME = /^[A-Za-z!][\w@!:.-]{0,99}$/;
const events: { name: string; at: number; times: number }[] = [];

/** Notes that `name` just happened. A repeat of the last one is counted on it, so a loop cannot push the history out. */
export function noteEvent(name: string, now: number = performance.now()): void {
  if (!NAME.test(name)) return;
  const last = events[events.length - 1];
  if (last?.name === name) last.times += 1;
  else {
    events.push({ name, at: Math.round(now / 1000), times: 1 });
    if (events.length > MAX_EVENTS) events.shift();
  }
}

/** Oldest first: `3s add_files`, `4s doc_err x2`. */
export function timeline(): string[] {
  return events.map(({ name, at, times }) => `${at}s ${name}${times > 1 ? ` x${times}` : ''}`);
}

/** @testSeam */
export function resetTimelineForTests(): void {
  events.length = 0;
}
