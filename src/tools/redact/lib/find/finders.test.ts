import { afterEach, describe, expect, it, vi } from 'vitest';
import { foldForSearch, PRESET_FINDERS, termFinder } from './finders.ts';
import type { FoldedText, TextRange } from './types.ts';

/** The range of `needle`'s first occurrence in `text`, for asserting exact matches. */
function at(text: string, needle: string): TextRange {
  const start = text.indexOf(needle);
  if (start === -1) throw new Error(`fixture bug: ${JSON.stringify(needle)} not found in ${JSON.stringify(text)}`);
  return { start, end: start + needle.length };
}

describe('foldForSearch', () => {
  it('case-folds Latin text', () => {
    expect(foldForSearch('Jane DOE').folded).toBe('jane doe');
  });

  it('drops Hebrew niqqud but keeps the letters', () => {
    const { folded } = foldForSearch('שָׁלוֹם');
    expect(folded).toBe('שלום');
  });

  it('keeps maqaf and sof pasuq, which are punctuation, not points', () => {
    const { folded } = foldForSearch('א־ב׃');
    expect(folded).toBe('א־ב׃');
  });

  it('drops Arabic harakat', () => {
    const { folded } = foldForSearch('مَرْحَبًا');
    expect(folded).toBe(foldForSearch('مرحبا').folded);
  });

  it('drops zero-width marks and soft hyphens', () => {
    const { folded } = foldForSearch('a​b­c﻿d');
    expect(folded).toBe('abcd');
  });

  it('collapses any whitespace run, including a line break, to one space', () => {
    expect(foldForSearch('a\n\n  \tb').folded).toBe('a b');
    expect(foldForSearch('a  b').folded).toBe('a b');
  });

  it('unifies dash variants to a plain hyphen', () => {
    expect(foldForSearch('03–12345').folded).toBe('03-12345');
    expect(foldForSearch('a−b').folded).toBe('a-b');
  });

  it('straightens curly quotes', () => {
    expect(foldForSearch('“Hi” ‘there’').folded).toBe('"hi" \'there\'');
  });

  it('toRaw maps every folded index back to where that character started, and its last entry is text.length', () => {
    const text = 'a​B c';
    const { folded, toRaw } = foldForSearch(text);
    expect(folded).toBe('ab c');
    expect(toRaw).toHaveLength(folded.length + 1);
    expect(toRaw[0]).toBe(0); // 'a'
    expect(toRaw[1]).toBe(2); // 'B' (raw index 1 is the dropped zero-width char)
    expect(toRaw[2]).toBe(3); // ' '
    expect(toRaw[3]).toBe(4); // 'c'
    expect(toRaw[4]).toBe(text.length);
  });
});

// The folding as it was at 46318fce6, kept word for word as the reference. Do not edit it.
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

/**
 * Case-folds, NFKC-normalizes per character, drops marks and zero-width
 * characters, collapses whitespace runs to one ' ', and unifies dashes and
 * curly quotes. `toRaw` has `folded.length + 1` entries: `toRaw[i]` is the
 * raw index where `folded[i]` started, and `toRaw[folded.length]` is
 * `text.length`, so any folded `[start, end)` maps back to a raw range.
 */
function frozenFold(text: string): FoldedText {
  let folded = '';
  const toRaw: number[] = [];
  const len = text.length;
  let i = 0;

  while (i < len) {
    const ch = text[i];
    const code = text.charCodeAt(i);

    if (isRemovedCode(code)) {
      i += 1;
      continue;
    }

    if (isSpaceChar(ch)) {
      const start = i;
      let j = i + 1;
      while (j < len && isSpaceChar(text[j])) j += 1;
      folded += ' ';
      toRaw.push(start);
      i = j;
      continue;
    }

    if (isDashCode(code)) {
      folded += '-';
      toRaw.push(i);
      i += 1;
      continue;
    }

    const straight = STRAIGHT_QUOTES[ch];
    if (straight) {
      folded += straight;
      toRaw.push(i);
      i += 1;
      continue;
    }

    const mapped = ch.toLocaleLowerCase('und').normalize('NFKC');
    // By code unit, where the original went by character: that lost one entry for each character two units long.
    for (let unit = 0; unit < mapped.length; unit += 1) {
      folded += mapped[unit];
      toRaw.push(i);
    }
    i += 1;
  }

  toRaw.push(len);
  return { folded, toRaw };
}

describe('foldForSearch against the reference folding', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The first input that folds differently, so a sweep of every code unit asserts once. */
  const differs = (text: string): boolean => {
    const got = foldForSearch(text);
    const want = frozenFold(text);
    return got.folded !== want.folded || got.toRaw.length !== want.toRaw.length || got.toRaw.some((raw, i) => raw !== want.toRaw[i]);
  };
  const sweep = (contexts: ((c: string) => string)[]) => {
    const wrong: string[] = [];
    for (let code = 0; code <= 0xffff && wrong.length === 0; code += 1) {
      const c = String.fromCharCode(code);
      for (const context of contexts) if (differs(context(c))) wrong.push(JSON.stringify(context(c)));
    }
    return wrong;
  };

  it('agrees on every code unit between letters and alone', () => {
    expect(sweep([(c) => c, (c) => `A${c}B`, (c) => `\u05d0${c}${c}\u05d1`])).toEqual([]);
  });

  it('agrees on every code unit beside whitespace', () => {
    expect(sweep([(c) => ` ${c}`, (c) => `${c} `, (c) => `a ${c} b`, (c) => ` ${c}${c} `, (c) => `\n${c}\t`])).toEqual([]);
  });

  it('keeps a byte order mark inside a whitespace run, but not another zero-width mark', () => {
    expect(foldForSearch('a \ufeff b').folded).toBe('a b');
    expect(foldForSearch('a \u200b b').folded).toBe('a  b');
    expect(foldForSearch('a\ufeffb').folded).toBe('ab');
  });

  it.each([
    '', '\u{1f600}', 'A \u{1f600} B', '\u{10400}\u{1d400}', '\u{2f800} x', '\ud800', '\udc00', 'a\ud800 \udc00b',
    '\udc00\ud800', '\ufa6c\ufa6c after', '\ufdfa x', '\u0130STANBUL', '\u039f\u0394\u039f\u03a3', '\ufeff \ufeff', ' \u00ad\ufeff\u05b0 ',
  ])('agrees on %j', (text) => {
    expect(foldForSearch(text)).toStrictEqual(frozenFold(text));
  });

  it('agrees on seeded mixes of many scripts', () => {
    // mulberry32, fixed seed: the same strings on every run.
    let seed = 0x5eed;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const ranges: [number, number][] = [
      [0x00, 0x7f], [0xa0, 0x24f], // Latin
      [0x0591, 0x05f4], [0xfb1d, 0xfb4f], // Hebrew with niqqud, presentation forms
      [0x0600, 0x06ff], [0xfb50, 0xfdff], [0xfe70, 0xfeff], // Arabic with harakat, presentation forms
      [0x0900, 0x097f], [0x0e01, 0x0e5b], // Devanagari, Thai
      [0x3000, 0x30ff], [0x4e00, 0x4eff], [0xac00, 0xacff], [0xf900, 0xfaff], [0xff00, 0xffef], // CJK, full width
      [0x0400, 0x04ff], // Cyrillic
      [0x2000, 0x206f], [0x2212, 0x2212], [0xd800, 0xdfff], // spaces, dashes, quotes, surrogates
    ];
    const between = [' ', '\n', '\t', '\ufeff', '\u00a0', '-', '\u2019', '\u{1f600}', '\u{20000}'];
    const wrong: string[] = [];
    for (let n = 0; n < 4000 && wrong.length === 0; n += 1) {
      // Mostly one or two scripts to a string, as on a page.
      const scripts = [ranges[Math.floor(random() * ranges.length)]!, ranges[Math.floor(random() * ranges.length)]!];
      let text = '';
      const length = Math.floor(random() * 60);
      for (let i = 0; i < length; i += 1) {
        const roll = random();
        if (roll < 0.25) text += between[Math.floor(random() * between.length)];
        else {
          const [from, to] = roll < 0.9 ? scripts[i % 2]! : ranges[Math.floor(random() * ranges.length)]!;
          text += String.fromCharCode(from + Math.floor(random() * (to - from + 1)));
        }
      }
      if (differs(text)) wrong.push(JSON.stringify(text));
    }
    expect(wrong).toEqual([]);
  });

  it('normalizes each distinct character at most once, however long the text', async () => {
    // A module of its own, so nothing folded earlier is already known.
    vi.resetModules();
    const fresh = await import('./finders.ts');
    const text = 'Jane \u05e9\u05c1\u05b8\u05dc\u05d5\u05b9\u05dd \u0645\u064e\u0631\u062d\u0628\u0627 \u0928\u092e\u0938\u094d\u0924\u0947 \u4f60\u597d \uff21 \u041f\u0440\u0438\u0432\u0435\u0442\n'.repeat(200);
    const normalize = vi.spyOn(String.prototype, 'normalize');
    fresh.foldForSearch(text);
    fresh.foldForSearch(text);
    expect(normalize.mock.calls.length).toBeGreaterThan(0);
    expect(normalize.mock.calls.length).toBeLessThanOrEqual(new Set(text).size);
  });
});

describe('a character that folds to one outside the BMP', () => {
  it('gives every folded code unit a raw position, for every code unit there is', () => {
    const wrong: string[] = [];
    for (let code = 0; code < 0x10000; code += 1) {
      const { folded, toRaw } = foldForSearch(`a${String.fromCharCode(code)}b`);
      if (toRaw.length !== folded.length + 1) wrong.push(code.toString(16));
    }
    expect(wrong).toEqual([]);
  });

  it('does not shift the matches after it', () => {
    expect(termFinder('ab')('\ufa6cab')).toEqual([{ start: 1, end: 3 }]);
    expect(termFinder('ab')('\ufa6cab and more')).toEqual([{ start: 1, end: 3 }]);
  });
});

describe('termFinder', () => {
  it('matches case-insensitively in Latin text', () => {
    const text = 'Please call JANE DOE about it.';
    expect(termFinder('jane doe')(text)).toEqual([at(text, 'JANE DOE')]);
  });

  it('matches a term without niqqud against text that has it', () => {
    const text = 'קראתי בַּסֵּפֶר אתמול';
    const matches = termFinder('בספר')(text);
    expect(matches).toEqual([at(text, 'בַּסֵּפֶר')]);
  });

  it('matches across a line break where the term has a plain space', () => {
    const text = 'Signed by Jane\nDoe on Monday';
    const matches = termFinder('Jane Doe')(text);
    expect(matches).toEqual([{ start: text.indexOf('Jane'), end: text.indexOf('Doe') + 'Doe'.length }]);
  });

  it('finds one non-overlapping match, not two, for an overlapping candidate', () => {
    expect(termFinder('aaa')('aaaa')).toEqual([{ start: 0, end: 3 }]);
  });

  it('matches a dash variant in the text against a plain hyphen in the term', () => {
    const text = 'ref no. 03–12345 here';
    expect(termFinder('03-12345')(text)).toEqual([at(text, '03–12345')]);
  });

  it('extends the match end over trailing marks that belong to the last matched letter', () => {
    const text = 'הבא שָׁלוֹם עכשיו';
    const matches = termFinder('שלום')(text);
    expect(matches).toEqual([at(text, 'שָׁלוֹם')]);
  });

  it('finds nothing for an empty or whitespace-only term', () => {
    expect(termFinder('')('anything here')).toEqual([]);
    expect(termFinder('   ')('anything here')).toEqual([]);
  });

  it('finds multiple non-overlapping occurrences left to right', () => {
    const text = 'cat sat cat mat cat';
    const matches = termFinder('cat')(text);
    expect(matches).toHaveLength(3);
    expect(matches.map((r) => text.slice(r.start, r.end))).toEqual(['cat', 'cat', 'cat']);
  });
});

describe('PRESET_FINDERS.email', () => {
  const finder = PRESET_FINDERS.email;

  const positives = [
    ['contact: jane.doe@example.com please', 'jane.doe@example.com'],
    ['write to bob+redact@sub.example.co.uk now', 'bob+redact@sub.example.co.uk'],
    ['שלח מייל ל office@company.org היום', 'office@company.org'],
    ['a.b_c%1@my-domain.io', 'a.b_c%1@my-domain.io'],
    ['<user123@test-mail.net>', 'user123@test-mail.net'],
    ['פנייה בדוא"ל: hello@world.travel בבקשה', 'hello@world.travel'],
    ["it's o'brien@place.com right there", "o'brien@place.com"],
    ['single contact here: first@one.com please', 'first@one.com'],
    ['no.dots.here@a.b.c.d.io', 'no.dots.here@a.b.c.d.io'],
    ['(admin@localhost.dev)', 'admin@localhost.dev'],
    ['ת.ז ופרטים: reply-here@my.museum ok', 'reply-here@my.museum'],
    ['UPPER@EXAMPLE.COM works too', 'UPPER@EXAMPLE.COM'],
  ] as const;

  const negatives = [
    'no email address in this sentence at all',
    'almost@ but not quite',
    '@missing-local-part.com',
    'user@',
    'טקסט רגיל בלי כתובת מייל',
    'price is $5 @ store, not an email',
    'user@domain (no dot after domain)',
    'call 03-1234567 instead of emailing',
  ];

  it.each(positives)('finds the email in %j', (text, expected) => {
    expect(finder(text)).toEqual([at(text, expected)]);
  });

  it.each(negatives)('finds nothing in %j', (text) => {
    expect(finder(text)).toEqual([]);
  });
});

describe('PRESET_FINDERS.phone', () => {
  const finder = PRESET_FINDERS.phone;

  const positives = [
    ['טלפון: 03-1234567 בבקשה', '03-1234567'],
    ['call me at +1 (415) 555-2671 today', '+1 (415) 555-2671'],
    ['נייד 050-1234567 זמין', '050-1234567'],
    ['office line 02.123.4567 ext', '02.123.4567'],
    ['international +44 20 7946 0958 line', '+44 20 7946 0958'],
    ['mobile: 0501234567 direct', '0501234567'],
    ['fax +972-3-1234567 works', '+972-3-1234567'],
    ['תתקשרו ל 03 123 4567 בבוקר', '03 123 4567'],
    ['reach us (03) 123-4567 anytime', '(03) 123-4567'],
    ['us number 415-555-2671 ok', '415-555-2671'],
    ['פקס: 077-9998877 קבוע', '077-9998877'],
    ['dial +1-800-555-0199 free', '+1-800-555-0199'],
  ] as const;

  const negatives = [
    'ת.ז. 123456782', // a bare run with no trunk 0 or + is an ID, not a phone
    'meeting is on 2024-09-27 at noon',
    'born on 27/09/2024 exactly',
    'no phone number mentioned here',
    'טקסט ללא מספר טלפון בכלל',
    'order number 12',
    'code A1-B2 is not a phone',
    'invoice date 2024.09.27 listed',
    'just the digits 12345 alone',
    'SSN: 123-45-6789 is a 3-2-4 shape, not a phone',
  ];

  it.each(positives)('finds the phone in %j', (text, expected) => {
    expect(finder(text)).toEqual([at(text, expected)]);
  });

  it.each(negatives)('finds nothing in %j', (text) => {
    expect(finder(text)).toEqual([]);
  });
});

describe('PRESET_FINDERS.idNumber', () => {
  const finder = PRESET_FINDERS.idNumber;

  const positives = [
    ['ת.ז. 123456782 מצורף', '123456782'],
    ['ssn 123-45-6789 on file', '123-45-6789'],
    ['card 4111 1111 1111 1111 charged', '4111 1111 1111 1111'],
    ['תעודת זהות: 987654321 שלי', '987654321'],
    ['account 12345678 opened', '12345678'],
    ['id number 1234567890123456789 max', '1234567890123456789'],
    ['grouped 1234-5678-9012 code', '1234-5678-9012'],
    ['מספר זהות 111222333 רשום', '111222333'],
    ['reference 22334455 stored', '22334455'],
    ['card number 5500 0000 0000 0004 here', '5500 0000 0000 0004'],
    ['תז לקוח 456789123 נשלח', '456789123'],
    ['batch 987 654 321 done', '987 654 321'],
  ] as const;

  const negatives = [
    'ref number 1234567 only seven digits',
    'too long abc12345678901234567890def to count',
    'order AB123456789 has letters attached',
    'טקסט בלי שום מספר זהות כלל',
    'small code 12 34 not enough digits',
    'year 2024 alone is short',
    'phone-like 03-1234567 has only nine digits total',
    'version v1.2.3 build 45 not an id',
    'Mobile: 054-123-4567 is a 3-3-4 phone shape, not an id',
    'Date of birth: 1990-04-12 is a date, not an id',
  ];

  it.each(positives)('finds the id in %j', (text, expected) => {
    expect(finder(text)).toEqual([at(text, expected)]);
  });

  it.each(negatives)('finds nothing in %j', (text) => {
    expect(finder(text)).toEqual([]);
  });
});

/** The matched text of every phone the preset finds, in order. */
const phonesIn = (text: string) => PRESET_FINDERS.phone(text).map((r) => text.slice(r.start, r.end));

describe('PRESET_FINDERS.phone next to other values', () => {
  it.each([
    // A year is no country code, so a bracket behind it opens a new value.
    ['14 July 1992 (202) 555-0142', ['(202) 555-0142']],
    ['(03) 123-4567 (054) 123-4567', ['(03) 123-4567', '(054) 123-4567']],
    // A match never starts or stops in the middle of a dashed number.
    ['4111-1111-1111-1111 020 7946 0958', ['020 7946 0958']],
    ['202-555-0142 202-555-0143', ['202-555-0142', '202-555-0143']],
    ['03-1234567 054-1234567', ['03-1234567', '054-1234567']],
    ['14.07.1992 202-555-0142', ['202-555-0142']],
    // Stacked in a column, or side by side in two ('\t' is a column gap).
    ['202 555 0142\n202 555 0143', ['202 555 0142', '202 555 0143']],
    ['01 23 45 67 89\n01 23 45 67 88', ['01 23 45 67 89', '01 23 45 67 88']],
    ['03 123 4567\t054 123 4567', ['03 123 4567', '054 123 4567']],
    ['9123 4567\n8123 4567', ['9123 4567', '8123 4567']],
    ['1992\t202 555 0142', ['202 555 0142']],
    ['1992\t555-0142', ['555-0142']],
    ['3\t0541234567', ['0541234567']],
    ['212 555\n1234 12.03.2024', ['212 555\n1234']],
    ['(202) 555-0142\t14 July 1992', ['(202) 555-0142']],
    ['9123 4567\t1992', ['9123 4567']],
    ['555-0142\t14 July 1992', ['555-0142']],
    ['3\t202-555-0142\n4\t202-555-0143', ['202-555-0142', '202-555-0143']],
  ])('keeps the values in %j apart', (text, expected) => {
    expect(phonesIn(text)).toEqual(expected);
  });

  it.each([
    'Account 12 3456 7890 12',
    'IBAN GB29 NWBK 6016 1331 9268 19',
    'grouped 1234-5678-9012 code',
    '2019\t2020\t2021',
    // A block that reads as a year does not make a card a phone.
    'card 4111 1111 2019 1111',
    'card 2019 1111 1111 1111',
    // A card in four boxes, and one with 19 digits.
    '4580\t1234\t5678\t9012',
    '4580 1234 5678 9012 345',
  ])('finds nothing in %j', (text) => {
    expect(phonesIn(text)).toEqual([]);
  });

  it.each([
    // One number over a line break or a wide gap, its front too short to be a number.
    'call +1 415\n555 2671 now',
    'call 415-555-\n2671 now',
    'call +1 415 555\n2671 now',
    'call +44 (0)20 7946\n0958 now',
    'call +55 11 91234-\n5678 now',
    'call +972-\n54-1234567 now',
    'call 1300 738\n610 now',
    'call 9123\n4567 now',
    'call +1\n(415) 555-2671 now',
    'area (11)\t91234-5678 now',
    'area 972\t541234567 now',
    'area 0044\t2079460958 now',
    'boxes 9123\t4567 now',
    'boxes 1800\t555 0199 now',
    'boxes 020 7946\t0958 now',
    'boxes +972 54 123\t4567 now',
    // Written in pairs at the end, so a line can wrap in front of the last one.
    'call 0532 123 45\n67 now',
    'call 8 (495) 123-45-\n67 now',
    'call 0044 7700 900\n123 now',
    'area (202)\t555-0142 now',
    'area 054\t123-4567 now',
    'boxes +972\t54\t1234567 now',
    // A country code in front of a bracket, with and without a plus.
    'call 1 (800) 555-0199 now',
    'call 8 (495) 123-45-67 now',
    'call 0044 (20) 7946 0958 now',
    'call +44 (0)20 7946 0958 now',
    'call +972 54 (123) 4567 now',
    // No plus and no trunk 0.
    'call 1-800-555-0199 now',
    'call 972-54-1234567 now',
    'call 44 20 7946 0958 now',
    'call 9876 5432 10 now',
    'call 138 0013 8000 now',
    'call 555-0142 now',
    // Four, four, four behind a trunk 0 is a phone in some countries; an IBAN's
    // digits can look the same, and the shape alone cannot tell them apart.
    'call 0755 1234 5678 now',
  ])('still finds the whole number in %j', (text) => {
    expect(phonesIn(text)).toEqual([text.replace(/^[a-z]+ | now$/g, '')]);
  });
});

describe('PRESET_FINDERS.phone on a number with another value behind it', () => {
  // Nothing says where the phone ends here, so it stays covered with what follows,
  // and is never taken for an account number.
  it.each([
    ['138 0013 8000 14 July', '138 0013 8000 14'],
    ['9123 4567\n2019 report', '9123 4567\n2019'],
    ['9123 4567\n23 July', '9123 4567\n23'],
    ['25/07/1969 9123 4567', '1969 9123 4567'],
    ['9123 4567 2019 report', '9123 4567 2019'],
  ])('covers the whole phone in %j', (text, expected) => {
    expect(phonesIn(text)).toEqual([expected]);
  });
});

describe('account numbers belong to one of the two presets', () => {
  // The phone preset gives up blocks of four only where the ID preset takes them.
  it.each([
    'Account 12 3456 7890 12',
    'code 1234-5678-9012',
    'code 1234.5678.9012',
    'code 1234 - 5678 - 9012',
    'IBAN IL62 0108 0000 0099',
  ])('covers the blocks of %j', (text) => {
    const covered = [...PRESET_FINDERS.phone(text), ...PRESET_FINDERS.idNumber(text)];
    const blocks = text.search(/\d/);
    expect(covered).toEqual([{ start: blocks, end: text.length }]);
  });

  it('covers an account the ID preset drops because of the column beside it', () => {
    const text = '1234 5678 9012\t054 123 4567';
    expect(PRESET_FINDERS.idNumber(text)).toEqual([]);
    expect(phonesIn(text)).toEqual(['1234 5678 9012', '054 123 4567']);
  });
});

describe('PRESET_FINDERS.idNumber over a column gap', () => {
  it.each(['123\t45\t6789', '123 \t45\t 6789', '4111\t1111\t1111\t1111'])('finds %j as it does with plain spaces', (text) => {
    expect(PRESET_FINDERS.idNumber(text)).toEqual([{ start: 0, end: text.length }]);
  });
});

describe('PRESET_FINDERS on a mixed sample', () => {
  const text = 'Phone: +1 (555) 010-7788 Mobile: 054-123-4567\n'
    + 'SSN: 123-45-6789 Card: 4111 1111 1111 1111\n'
    + 'Date of birth: 1990-04-12 Case number 2024-17';

  it('phone claims only the two real phone numbers, not the SSN', () => {
    const matches = PRESET_FINDERS.phone(text).map((r) => text.slice(r.start, r.end));
    expect(matches).toEqual(['+1 (555) 010-7788', '054-123-4567']);
  });

  it('idNumber claims the SSN and the card, not the mobile number or the date', () => {
    const matches = PRESET_FINDERS.idNumber(text).map((r) => text.slice(r.start, r.end));
    expect(matches).toEqual(['123-45-6789', '4111 1111 1111 1111']);
  });
});
