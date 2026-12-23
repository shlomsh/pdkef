// The contract for pinned notes (SEO-57): what a note is and where the approved ones live. Read once per build
// (`notesAtBuild.ts`), shown by the island, written by `scripts/ratings-approve.mjs`. Words appear only after Shlomi
// approved a comment a person agreed to show; anyone can post to the rating endpoint. Most ratings have no words,
// so a recent vote is a note too (SEO-58): its tool, its stars and its place, none of it free text.
import { mixNotes } from './notesMix.js';
import { RATING_TOOLS, MAX_COMMENT_LENGTH, type RatingTool, type Stars, STARS } from '../lib/telemetry/ratingSchema.js';

export interface PinnedNote {
  readonly tool: RatingTool;
  readonly stars: Stars;
  /** Only on an approved note. */
  readonly comment?: string;
  /** Written out by hand at approval, "Nakuru, Kenya". Never a name. */
  readonly place?: string;
  /** The country code: the flag on any note, and a vote's country name (English on every page, like an approved note's place). */
  readonly country?: string;
  /** A vote's region, by name, when it has one. */
  readonly region?: string;
  /** The UTC day of the vote, YYYY-MM-DD, shown as the note's date. */
  readonly day?: string;
}

/** Redis list of approved notes, one JSON string each, newest last. */
export const NOTES_KEY = 'rating:notes';
/** How many approved notes are read, newest first. */
export const NOTES_MAX = 30;
/** The most a board shows: five screens of three by three. */
const NOTES_PER_BOARD = 45;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PLACE_LENGTH = 60;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Exactly an approved note's fields or a vote's, in range, with an optional day, or null. Used on both sides of the wire. */
export function parseNote(value: unknown): PinnedNote | null {
  if (!isObject(value)) return null;
  const { day, ...rest } = value;
  if (!('day' in value)) return parseUndated(rest);
  if (typeof day !== 'string' || !DAY.test(day)) return null;
  const note = parseUndated(rest);
  return note && Object.freeze({ ...note, day });
}

function parseUndated(value: Record<string, unknown>): PinnedNote | null {
  const { tool, stars, comment, place, country, region } = value;
  if (typeof tool !== 'string' || !(RATING_TOOLS as readonly string[]).includes(tool)) return null;
  if (!(STARS as readonly unknown[]).includes(stars)) return null;
  const hasCountry = 'country' in value;
  if (hasCountry && (typeof country !== 'string' || !/^[A-Z]{2}$/.test(country))) return null;
  if (!('comment' in value)) {
    if (!hasCountry) return null;
    const note = { tool: tool as RatingTool, stars: stars as Stars, country: country as string };
    if (Object.keys(value).length === 3) return Object.freeze(note);
    if (Object.keys(value).length !== 4 || typeof region !== 'string' || region === '' || [...region].length > MAX_PLACE_LENGTH) return null;
    return Object.freeze({ ...note, region });
  }
  if (Object.keys(value).length !== (hasCountry ? 5 : 4)) return null;
  if (typeof comment !== 'string' || comment.trim() === '' || [...comment].length > MAX_COMMENT_LENGTH) return null;
  if (typeof place !== 'string' || place.trim() === '' || [...place].length > MAX_PLACE_LENGTH) return null;
  return Object.freeze({ tool: tool as RatingTool, stars: stars as Stars, comment, place, ...(hasCountry ? { country: country as string } : {}) });
}

/**
 * Whether a tool page's board shows only that tool's notes. Off for now (Shlomi): a tool with a single note
 * (Merge) looked bare, so every board shows the notes of any tool until each tool has enough to be proud of.
 * Turn it back on then; the filter below is kept and tested.
 */
const FILTER_NOTES_BY_TOOL = false;

/** What a board shows, mixed: that tool's notes when filtering is on, otherwise any tool's. */
export function notesToShow(
  notes: readonly PinnedNote[],
  tool?: RatingTool,
  filterByTool: boolean = FILTER_NOTES_BY_TOOL,
): readonly PinnedNote[] {
  return mixNotes(tool && filterByTool ? notes.filter((n) => n.tool === tool) : notes, NOTES_PER_BOARD);
}

/** Every note some board shows: what the one flag file every board names has to carry (MEM-42). */
export function notesOnBoards(notes: readonly PinnedNote[], filterByTool: boolean = FILTER_NOTES_BY_TOOL): readonly PinnedNote[] {
  const shown = new Set([undefined, ...RATING_TOOLS].flatMap((tool) => notesToShow(notes, tool, filterByTool)));
  return notes.filter((n) => shown.has(n));
}
