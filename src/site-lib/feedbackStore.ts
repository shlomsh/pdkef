// Private feedback in the store (PDK-299): a list of its own beside the ratings, with a daily cap of its own, so
// neither can use up the other. Only `npm run feedback:read` reads it; nothing that builds the site does.
import type { FeedbackEvent } from '../lib/telemetry/feedbackSchema.js';
import type { Command } from './ratingStore.js';

export const FEEDBACK_DAILY_CAP = 300;
/** @testSeam */
export const FEEDBACK_ENTRIES_KEY = 'feedback:entries';
const FEEDBACK_ENTRIES_KEEP = 10000;

export const feedbackTotalKey = (day: string) => `feedback:total:${day}`;

/** What was sent and the day, nothing about the sender: unlike a rating, no country or region either. */
export function feedbackEntryCommands(event: FeedbackEvent, day: string): Command[] {
  return [
    ['RPUSH', FEEDBACK_ENTRIES_KEY, JSON.stringify({ day, ...event.properties })],
    ['LTRIM', FEEDBACK_ENTRIES_KEY, -FEEDBACK_ENTRIES_KEEP, -1],
  ];
}
