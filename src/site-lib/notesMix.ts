// The order of the board's notes (PDK-223): many different people, whatever part of the strip is in view. Pure.
import { IN_VIEW } from './notesStrip.js';
import type { PinnedNote } from './pinnedNote.js';

/** Of the first screen's nine, how many carry words while there are votes from other countries to lie among them.
 *  Later screens share out the words that are left. */
const WORDS_FIRST = 6;
/** The order a screen's nine places, column by column, are given to words: any run of these lies scattered. */
const WORD_PLACES = [0, 4, 8, 2, 3, 7, 1, 5, 6];
/** Each screen starts two places on in that order, so an arrow never lands on the same picture. */
const wordPlaces = (screen: number) => WORD_PLACES.map((_, i) => WORD_PLACES[(i + screen * 2) % IN_VIEW]!);

const newestFirst = (a: PinnedNote, b: PinnedNote) => (b.day ?? '').localeCompare(a.day ?? '');

/** Whether the screen already has someone from there. Two people of unknown country are not one country. */
const seen = (n: PinnedNote, screen: readonly PinnedNote[]) => !!n.country && screen.some((s) => s.country === n.country);

/** Takes the next note out of `from`: a country this screen lacks, then a tool it lacks, then the newest. */
function takeNext(from: PinnedNote[], screen: readonly PinnedNote[]): PinnedNote {
  const cost = (n: PinnedNote) => (seen(n, screen) ? 2 : 0) + (screen.some((s) => s.tool === n.tool) ? 1 : 0);
  let best = 0;
  from.forEach((n, i) => { if (cost(n) < cost(from[best]!)) best = i; });
  return from.splice(best, 1)[0]!;
}

/**
 * At most `most` notes, a screen of nine at a time: each screen shows as many countries and tools as it can, with
 * the notes in words spread along the whole strip and lying among the votes. Words stand in for votes that would
 * only repeat a country, and a note in words is never left out for a vote.
 */
export function mixNotes(notes: readonly PinnedNote[], most: number): readonly PinnedNote[] {
  const words = notes.filter((n) => n.comment).sort(newestFirst).slice(0, most);
  const votes = notes.filter((n) => !n.comment).sort(newestFirst);
  const total = Math.min(most, words.length + votes.length);
  const mixed: PinnedNote[] = [];
  while (mixed.length < total) {
    const left = total - mixed.length;
    const size = Math.min(IN_VIEW, left);
    // The first screen has a country's words once: votes from elsewhere come before its second note.
    const share = mixed.length === 0
      ? Math.min(WORDS_FIRST, new Set(words.map((n) => n.country ?? n)).size)
      : Math.ceil(words.length / Math.ceil(left / IN_VIEW));
    // More than its share where votes run out, or where the screens to come could not hold the rest.
    const wordCount = Math.min(words.length, size, Math.max(share, size - votes.length, words.length - (left - size)));
    const picked: PinnedNote[] = [];
    while (picked.length < size) {
      const isNew = (n: PinnedNote) => !seen(n, picked);
      const inWords = picked.length < wordCount || (!votes.some(isNew) && words.some(isNew));
      picked.push(takeNext(inWords ? words : votes, picked));
    }
    const inWords = picked.filter((n) => n.comment);
    const inVotes = picked.filter((n) => !n.comment);
    const places = new Set(wordPlaces(mixed.length / IN_VIEW).filter((p) => p < size).slice(0, inWords.length));
    for (let p = 0; p < size; p++) mixed.push((places.has(p) ? inWords : inVotes).shift()!);
  }
  return mixed;
}
