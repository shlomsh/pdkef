/**
 * RED-02: pure text finders over `PageText.text` (see `types.ts`). No DOM, no
 * pdf.js import; the same text always gives the same ranges.
 *
 * `foldForSearch` gives every finder a script-neutral, case-neutral view of
 * the raw text plus a map back to raw offsets, so a term search and a preset
 * regex both work on visible characters only: Hebrew niqqud, Arabic harakat,
 * zero-width marks and whitespace runs never change whether two spellings
 * match.
 */

import type { Finder, FoldedText, TextRange } from './types.ts';

/** Hebrew points and cantillation, except the four that are punctuation. */
function isHebrewMark(code: number): boolean {
  if (code < 0x0591 || code > 0x05c7) return false;
  return code !== 0x05be && code !== 0x05c0 && code !== 0x05c3 && code !== 0x05c6;
}

/** Arabic harakat (short vowels, sukun, shadda, tanwin) and superscript alef. */
function isArabicMark(code: number): boolean {
  return (code >= 0x064b && code <= 0x065f) || code === 0x0670;
}

/** Zero-width joins, directional marks and formatting characters. */
function isZeroWidth(code: number): boolean {
  if (code === 0x00ad || code === 0xfeff) return true;
  if (code >= 0x200b && code <= 0x200f) return true;
  if (code >= 0x202a && code <= 0x202e) return true;
  if (code >= 0x2066 && code <= 0x2069) return true;
  return false;
}

function isRemovedCode(code: number): boolean {
  return isHebrewMark(code) || isArabicMark(code) || isZeroWidth(code);
}

/** Hyphens and dashes unified to '-'. */
function isDashCode(code: number): boolean {
  return (code >= 0x2010 && code <= 0x2015) || code === 0x2212;
}

const STRAIGHT_QUOTES: Record<string, string> = {
  '‘': "'", '’': "'", '‛': "'",
  '“': '"', '”': '"', '‟': '"',
};

/** Any whitespace, including a line break and NBSP; run-folded to one ' '. */
function isSpaceChar(ch: string): boolean {
  return /\s/.test(ch) || ch === ' ';
}

// What folding does to one UTF-16 code unit. It depends on nothing around it,
// so each is worked out once, when first met, and kept for every later page.
const UNSEEN = 0;
const KEPT = 1;
const CHANGED = 2;
const SPACE = 3;
const DROPPED = 4;
/** Dropped, but part of a whitespace run it stands in (U+FEFF, which `\s` matches too). */
const DROPPED_SPACE = 5;
const kinds = new Uint8Array(0x10000);
/** For a CHANGED unit: what it folds to, and how many code points that is. */
const changedTo: string[] = [];
const changedPoints: number[] = [];

function classify(code: number): number {
  const ch = String.fromCharCode(code);
  if (isRemovedCode(code)) return isSpaceChar(ch) ? DROPPED_SPACE : DROPPED;
  if (isSpaceChar(ch)) return SPACE;
  const mapped = isDashCode(code) ? '-' : STRAIGHT_QUOTES[ch] ?? ch.toLocaleLowerCase('und').normalize('NFKC');
  if (mapped === ch) return KEPT;
  changedTo[code] = mapped;
  changedPoints[code] = [...mapped].length;
  return CHANGED;
}

/**
 * Case-folds, NFKC-normalizes per character, drops marks and zero-width
 * characters, collapses whitespace runs to one ' ', and unifies dashes and
 * curly quotes. `toRaw[i]` is the raw index where `folded[i]` started, and the
 * last entry is `text.length`, so a folded `[start, end)` maps back to a raw
 * range. A character that folds to one outside the BMP (a few CJK
 * compatibility ideographs) has one entry for its two code units.
 */
export function foldForSearch(text: string): FoldedText {
  let folded = '';
  const toRaw: number[] = [];
  const len = text.length;
  let inSpace = false;
  // Start of the run of unchanged characters not yet copied into `folded`.
  let from = 0;

  for (let i = 0; i < len; i += 1) {
    const code = text.charCodeAt(i);
    let kind = kinds[code]!;
    if (kind === UNSEEN) kinds[code] = kind = classify(code);

    if (kind === KEPT) {
      toRaw.push(i);
      inSpace = false;
      continue;
    }

    if (from < i) folded += text.slice(from, i);
    from = i + 1;

    if (kind === CHANGED) {
      folded += changedTo[code]!;
      for (let point = changedPoints[code]!; point > 0; point -= 1) toRaw.push(i);
      inSpace = false;
    } else if (kind === SPACE) {
      if (!inSpace) {
        folded += ' ';
        toRaw.push(i);
      }
      inSpace = true;
    } else if (kind === DROPPED) {
      inSpace = false;
    }
  }

  if (from < len) folded += text.slice(from);
  toRaw.push(len);
  return { folded, toRaw };
}

/**
 * Finds every non-overlapping occurrence of `term` in text, ignoring case,
 * niqqud/harakat, zero-width marks, dash style and quote style, and treating
 * any run of whitespace in the term (including a line break) as matching any
 * run of whitespace in the text. Trailing marks that belong to the last
 * matched letter (e.g. Hebrew niqqud right after it) are folded into the
 * match. An empty term (after folding and trimming) finds nothing.
 */
export function termFinder(term: string): Finder {
  const foldedTerm = foldForSearch(term).folded.trim();
  if (!foldedTerm) return () => [];

  return (text, fold = () => foldForSearch(text)): TextRange[] => {
    const { folded, toRaw } = fold();
    const ranges: TextRange[] = [];
    let from = 0;

    while (from <= folded.length - foldedTerm.length) {
      const foldedStart = folded.indexOf(foldedTerm, from);
      if (foldedStart === -1) break;
      const foldedEnd = foldedStart + foldedTerm.length;

      const start = toRaw[foldedStart];
      let end = toRaw[foldedEnd];
      while (end < text.length && isRemovedCode(text.charCodeAt(end))) {
        end += 1;
      }

      ranges.push({ start, end });
      from = foldedEnd;
    }

    return ranges;
  };
}

function isWordCode(code: number): boolean {
  // ASCII letters/digits/underscore: keeps a preset from matching a digit run
  // that is really part of a longer alphanumeric token (an id, a code).
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
}

/** One proposal per shape, in order: earliest, then longest at that start. */
function sortAndDedupe(ranges: TextRange[]): TextRange[] {
  ranges.sort((a, b) => (a.start - b.start) || (b.end - a.end));
  const out: TextRange[] = [];
  let lastEnd = -1;
  for (const range of ranges) {
    if (range.start < lastEnd) continue;
    out.push(range);
    lastEnd = range.end;
  }
  return out;
}

/** local@domain.tld: a pragmatic RFC-ish shape, not full RFC 5322. */
const EMAIL_RE = /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+/g;

function emailFinder(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  for (const match of text.matchAll(EMAIL_RE)) {
    const start = match.index ?? 0;
    ranges.push({ start, end: start + match[0].length });
  }
  return ranges;
}

/**
 * +country, spaced/dotted/dashed/parenthesised local or international shapes,
 * 7-15 digits. Only a country code may stand in front of an opening bracket (a
 * year may not), and a match never starts or stops in the middle of a dashed or
 * dotted number.
 */
const PHONE_CANDIDATE_RE = /(?<!\d|\d[.-](?=\d))(?:(?:\+[\d\s).-]{1,9}|0{0,2}\d{1,3}[\s.-]{0,3})\(\d(?:[\s).-]{0,4}\d){5,10}|\+?\(?\d(?:[\s).-]{0,4}\d){6,14})(?![.-]?\d)/g;

function isDateLike(raw: string): boolean {
  const match = raw.match(/^(\d{1,4})([/.-])(\d{1,2})\2(\d{1,4})$/);
  if (!match) return false;
  const [, a, , b, c] = match;
  return (a.length === 4 && b.length <= 2 && c.length <= 2) || (a.length <= 2 && b.length <= 2 && c.length === 4);
}

/** The digit groups a shape has, in order, ignoring the separators between them. */
function digitGroupLengths(raw: string): number[] {
  return (raw.match(/\d+/g) ?? []).map((group) => group.length);
}

/** 3-2-4: a Social Security Number, not a phone number. */
function isSsnShaped(groups: number[]): boolean {
  return groups.length === 3 && groups[0] === 3 && groups[1] === 2 && groups[2] === 4;
}

/** 3-3-4 (a local mobile shape) or a leading '+'/'(': what the phone preset would claim. */
function isPhoneShaped(raw: string, groups: number[]): boolean {
  if (raw.startsWith('+') || raw.startsWith('(')) return true;
  return groups.length === 3 && groups[0] === 3 && groups[1] === 3 && groups[2] === 4;
}

/** Blocks of four with one kind of separator, perhaps behind an IBAN's two check
 * digits: how accounts and cards are printed. A trunk 0 in front may be a phone. */
const ACCOUNT_RE = /^(?!0)(?=\d+([ \t-]))(?:\d{2}\1)?(?:\d{4}\1){2,}\d{2,4}$/;
/** A local number of two blocks with a year on one side. */
const BESIDE_YEAR_RE = /^(?:(?:19|20)\d\d\D\d{4}\D\d{4}|\d{4}\D\d{4}\D(?:19|20)\d\d)$/;

/** Under 12 digits, or beside a year, blocks of four can be a local phone number. */
function isAccountShaped(raw: string): boolean {
  const printed = raw.replace(/ ?\t ?/g, '\t');
  return countDigits(raw) >= 12 && ACCOUNT_RE.test(printed) && !BESIDE_YEAR_RE.test(printed);
}

function countDigits(raw: string): number {
  return (raw.match(/\d/g) ?? []).length;
}

/** The part of a number that ends, or starts, at a line break or column gap. */
const FRONT_RE = /(?:[\d+().-]|[^\S\t\n])*$/;
const TAIL_RE = /^(?:[\d+().-]|[^\S\t\n])*/;
const TRAILING_DATE_RE = /\s\d{1,4}([.-])\d{1,2}\1\d{1,4}\s*$/;

/**
 * Whether one number runs on over the line break or column gap at `at`, rather
 * than ending there: its country or area code can stand in a box of its own,
 * and a line can wrap in the middle of it. In doubt it runs on, since a digit
 * left readable is worse than one covered too many.
 */
function carriesOver(text: string, at: number): boolean {
  const front = (text.slice(Math.max(0, at - 32), at).match(FRONT_RE)?.[0] ?? '').trim();
  const tail = (text.slice(at + 1, at + 33).match(TAIL_RE)?.[0] ?? '').replace(TRAILING_DATE_RE, '').trim();
  const frontDigits = countDigits(front);
  const tailDigits = countDigits(tail);
  const lineBreak = text[at] === '\n';
  // A hanging dash, a bracketed area code, or a '+' or trunk 0 and little more.
  if (/-$|\(\d{1,5}\)$/.test(front) || (/^(?:\+|0\d\d)/.test(front) && frontDigits < 7)) return true;
  // A year in front, or a tail that opens as a new number does.
  if (/^(?:19|20)\d\d$/.test(front) || /^[+(]/.test(tail)) return false;
  // A whole number behind it. One bare run is not: it needs a code in front.
  if (tailDigits >= 9 && !/^[1-9]\d+$/.test(tail)) return false;
  if (frontDigits < 7) return true;
  // The last pair of a number that ends in pairs (0532 123 45 67).
  if (lineBreak && /\D\d\d$/.test(front) && /^\d\d$/.test(tail)) return true;
  // Otherwise the front has to be short of a whole number: international with a
  // '+' or 00, trunk 0, local.
  if (tailDigits >= 7) return false;
  if (front.startsWith('+')) return frontDigits < 11;
  if (front.startsWith('00')) return frontDigits < 13;
  return frontDigits < (lineBreak || front.startsWith('0') ? 9 : 7);
}

function phoneFinder(text: string): TextRange[] {
  // An account is left to the ID number preset only where that preset finds it.
  const accounts = collectIdCandidates(text).filter((id) => isAccountShaped(text.slice(id.start, id.end)));
  let next = 0;
  // Same length as `text`, so a range in one is the same range in the other.
  const cells = text.replace(/[\t\n]/g, (_gap, at: number) => (carriesOver(text, at) ? ' ' : '|'));
  const ranges: TextRange[] = [];
  for (const match of cells.matchAll(PHONE_CANDIDATE_RE)) {
    const start = match.index;
    const end = start + match[0].length;
    const raw = text.slice(start, end);
    if (countDigits(raw) < 7 || countDigits(raw) > 15) continue;
    if (isDateLike(raw)) continue;
    const groups = digitGroupLengths(raw);
    if (isSsnShaped(groups)) continue;
    while (next < accounts.length && accounts[next].end < end) next += 1;
    if (next < accounts.length && accounts[next].start <= start) continue;
    // One unbroken run is a phone number only with a trunk '0' or a '+' in
    // front (0541234567, +972541234567); a bare run like 123456782 is an ID.
    if (groups.length === 1 && !/^[+0]/.test(raw)) continue;
    ranges.push({ start, end });
  }
  return sortAndDedupe(ranges);
}

/** 8-19 digits, plain or grouped by spaces/dashes (Israeli id, SSN, card, IBAN-free digits). */
const ID_SOLID_RE = /\d{8,19}/g;
/** A column gap ('\t', beside at most one space) joins groups as a space does. */
const ID_GROUPED_RE = /\d{2,4}(?:(?:\t ?| \t?|-)\d{2,4}){1,5}/g;

function collectIdCandidates(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  for (const re of [ID_SOLID_RE, ID_GROUPED_RE]) {
    for (const match of text.matchAll(re)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      const before = start > 0 ? text.charCodeAt(start - 1) : -1;
      const after = end < text.length ? text.charCodeAt(end) : -1;
      if (isWordCode(before) || isWordCode(after)) continue;
      const digitCount = (match[0].match(/\d/g) ?? []).length;
      if (digitCount < 8 || digitCount > 19) continue;
      if (isDateLike(match[0])) continue;
      if (isPhoneShaped(match[0], digitGroupLengths(match[0]))) continue;
      ranges.push({ start, end });
    }
  }
  return sortAndDedupe(ranges);
}

/**
 * Pragmatic shapes only, on the raw text (no folding needed: digits and `@`
 * read the same regardless of script). These are proposals for a person to
 * review, not a guarantee of what they find or miss.
 *
 * - `email`: local@domain.tld.
 * - `phone`: `+country` and local shapes with spaces/dots/dashes/parens, 7-15
 *   digits, not part of a longer digit run, excluding plain dates, a 3-2-4
 *   (SSN) grouping and an account or card the `idNumber` preset finds. It runs
 *   over a line break or column gap only for an unfinished number.
 * - `idNumber`: 8-19 digits, solid or grouped by spaces or dashes, not part
 *   of a longer digit or letter run, excluding dates and any shape (3-3-4, or
 *   a leading '+'/'(') the phone preset would claim.
 */
export const PRESET_FINDERS: Record<'email' | 'phone' | 'idNumber', Finder> = {
  email: emailFinder,
  phone: phoneFinder,
  idNumber: collectIdCandidates,
};
