// PDK-197: how many ratings, comments and changes of vote one sender may file a day, so one noisy
// sender cannot use up everyone's daily cap (`RATING_DAILY_CAP`). The count lives only in the running
// function's memory: the address is never written to the store or a log, and it goes with the first rating of
// a new day or when the instance stops. So the limit is best effort, per warm instance; the daily cap in the
// store stays the hard stop.

/**
 * A tenth of the day's cap: plenty for a person, or a few behind one address, rating several tools.
 * @testSeam
 */
export const SENDER_DAILY_LIMIT = 30;

/** Past this many addresses the memory starts over, so a flood from many addresses cannot grow it. */
const SENDERS_KEPT = 10_000;

/** The address to count by, or null when there is none. An IPv6 sender owns a whole /64, so it counts as one. */
export function senderOf(headers: { get(name: string): string | null }): string | null {
  // Vercel sets this header itself and drops whatever the client sent.
  const address = headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (!address) return null;
  if (!address.includes(':') || address.includes('.')) return address;
  // `::` stands for zero groups, so the ones it hides at the front are put back before the first four are read.
  const groups = address.split('::')[0]!.split(':').filter(Boolean);
  return [...groups, '0', '0', '0', '0'].slice(0, 4).join(':');
}

/** A counter that says whether this sender may file one more rating today. */
export function createSenderLimit(limit = SENDER_DAILY_LIMIT, kept = SENDERS_KEPT) {
  let countedDay = '';
  const counts = new Map<string, number>();
  return (sender: string | null, day: string): boolean => {
    if (sender === null) return true;
    if (day !== countedDay || (counts.size >= kept && !counts.has(sender))) {
      counts.clear();
      countedDay = day;
    }
    const count = (counts.get(sender) ?? 0) + 1;
    counts.set(sender, count);
    return count <= limit;
  };
}
