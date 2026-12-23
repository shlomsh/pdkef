// The order of the board's notes (PDK-223): many different people, whatever part of the strip is in view. Pure.
import { IN_VIEW } from './notesStrip.js';
import type { PinnedNote } from './pinnedNote.js';

/** Of the first screen's nine, how many carry words. Later screens share out the words that are left. */
const WORDS_FIRST = 6;
/** The order a screen's nine places, column by column, are given to words: any run of these lies scattered. */
const WORD_PLACES = [0, 4, 8, 2, 3, 7, 1, 5, 6];
/** Each screen starts two places on in that order, so an arrow never lands on the same picture. */
const wordPlaces = (screen: number) => WORD_PLACES.map((_, i) => WORD_PLACES[(i + screen * 2) % IN_VIEW]!);

const newestFirst = (a: PinnedNote, b: PinnedNote) => (b.day ?? '').localeCompare(a.day ?? '');

/** Takes the next note out of `from`: a country this screen lacks, then a tool it lacks, then the newest. */
function takeNext(from: PinnedNote[], screen: readonly PinnedNote[]): PinnedNote | undefined {
  const cost = (n: PinnedNote) =>
    (screen.some((s) => s.country === n.country) ? 2 : 0) + (screen.some((s) => s.tool === n.tool) ? 1 : 0);
  let best = 0;
  from.forEach((n, i) => { if (cost(n) < cost(from[best]!)) best = i; });
  return from.splice(best, 1)[0];
}

/**
 * Every note, a screen of nine at a time: each screen shows as many countries and tools as it can, with the notes
 * in words spread along the whole strip and lying among the votes. The first screen has the most words.
 */
export function mixNotes(notes: readonly PinnedNote[]): readonly PinnedNote[] {
  const words = notes.filter((n) => n.comment).sort(newestFirst);
  const votes = notes.filter((n) => !n.comment).sort(newestFirst);
  const mixed: PinnedNote[] = [];
  while (words.length + votes.length > 0) {
    const size = Math.min(IN_VIEW, words.length + votes.length);
    const screensLeft = Math.ceil((words.length + votes.length) / IN_VIEW);
    const share = mixed.length === 0 ? WORDS_FIRST : Math.ceil(words.length / screensLeft);
    // Votes that run out leave their places to words, and words that run out to votes.
    const wordCount = Math.min(words.length, Math.max(share, size - votes.length));
    const picked: PinnedNote[] = [];
    const take = (from: PinnedNote[], count: number) => Array.from({ length: count }, () => {
      const note = takeNext(from, picked)!;
      picked.push(note);
      return note;
    });
    const inWords = take(words, wordCount);
    const inVotes = take(votes, size - wordCount);
    const places = new Set(wordPlaces(mixed.length / IN_VIEW).filter((p) => p < size).slice(0, wordCount));
    for (let p = 0; p < size; p++) mixed.push((places.has(p) ? inWords : inVotes).shift()!);
  }
  return mixed;
}
