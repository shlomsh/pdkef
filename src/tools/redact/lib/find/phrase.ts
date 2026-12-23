/**
 * What to look for at the other places of the words a person covered or deleted. The note beside a box, the
 * question at Download and the check of the saved copy all go by this. Pure; no DOM.
 */
import { termFinder } from './finders.ts';
import type { Finder, TextRange } from './types.ts';

/** A phrase with fewer characters, spaces aside, is too little to search for reliably. */
const MIN_CHARS = 4;

/** Scripts that write few vowels: three letters are a whole surname (כהן, לוי), and are looked for as a word of their own. */
const SHORT_NAME = /^[\p{Script=Hebrew}\p{Script=Arabic}]{3}$/u;

const spaceless = (phrase: string) => phrase.replace(/\s+/g, '');
const isShortName = (phrase: string) => SHORT_NAME.test(phrase.replace(/\p{M}+/gu, ''));

export const longEnough = (phrase: string) => spaceless(phrase).length >= MIN_CHARS || isShortName(phrase);

// Brackets, quotes and full stops. Never # @ % or a dash in a number, which are part of the thing itself.
const AROUND = /[\p{Ps}\p{Pe}\p{Pi}\p{Pf}"'.,;:!?…*،؛؟，。、；：！？]/u;
const NO_WORD = /^\p{P}+$/u;

/**
 * The name in "(Nomvar," or "Nomvar’s", without what the sentence puts around it, since its other places rarely
 * have the same. Left as it is where that would be too short to look for.
 */
export function barePhrase(phrase: string): string {
  // Scanned from each end: a pattern anchored at the end takes seconds on a long row of dots or dashes.
  const words = phrase.trim().split(/\s+/);
  let first = 0;
  let last = words.length - 1;
  while (first < last && NO_WORD.test(words[first]!)) first += 1;
  while (last > first && NO_WORD.test(words[last]!)) last -= 1;
  const said = words.slice(first, last + 1).join(' ');
  let start = 0;
  let end = said.length;
  while (start < end && AROUND.test(said[start]!)) start += 1;
  while (end > start && AROUND.test(said[end - 1]!)) end -= 1;
  const bare = said.slice(start, end).replace(/['’]s$/i, '');
  return longEnough(bare) ? bare : phrase;
}

/** Whether the character beside `at` is in a word, looking past vowel points and accents, which are characters of their own. */
function inWord(text: string, at: number, towards: 1 | -1): boolean {
  let i = towards === 1 ? at : at - 1;
  while (/\p{M}/u.test(text[i] ?? '')) i += towards;
  return /[\p{L}\p{N}]/u.test(text[i] ?? '');
}

/** Whether a range starts or ends inside a longer word. */
export const cutsWord = (text: string, { start, end }: TextRange) =>
  (inWord(text, start, -1) && inWord(text, start, 1)) || (inWord(text, end, 1) && inWord(text, end, -1));

/** Finds a phrase wherever it is written, a short name only as a whole word. */
export function phraseFinder(phrase: string): Finder {
  const find = termFinder(phrase);
  return isShortName(phrase) ? (text, fold) => find(text, fold).filter((range) => !cutsWord(text, range)) : find;
}
