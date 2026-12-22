/** A rating note's day (UTC, YYYY-MM-DD) as a person reads it: on the board and on the note being written. */
export function noteDay(day: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${day}T00:00:00Z`));
  } catch {
    // expected: a locale this browser cannot format reads as the stored day
    return day;
  }
}
