import { describe, expect, it } from 'vitest';
import { barePhrase, cutsWord, longEnough, phraseFinder } from './phrase.ts';

describe('longEnough', () => {
  it.each([
    ['Dana', true], ['a b c d', true], ['Dan', false], ['a b c', false], ['123', false],
    ['כהן', true], ['כֹּהֵן', true], ['علي', true], ['אב', false],
  ])('"%s": %s', (phrase, enough) => {
    expect(longEnough(phrase)).toBe(enough);
  });
});

describe('barePhrase', () => {
  it.each([
    ['Nomvar', 'Nomvar'], ['(Nomvar,', 'Nomvar'], ['Nomvar’s', 'Nomvar'], ["Nomvar's.", 'Nomvar'], ['– Dana Example –', 'Dana Example'],
    ['(כהן,', 'כהן'], ['צה״ל', 'צה״ל'], ['Dan,', 'Dan,'], ['#4021', '#4021'], ['-5550', '-5550'], ['dana@example.com', 'dana@example.com'],
  ])('"%s" is looked for as "%s"', (phrase, bare) => {
    expect(barePhrase(phrase)).toBe(bare);
  });

  // A pattern anchored at the end takes minutes on these, which ends in the time limit of the test.
  it.each([['dashes', ' -'], ['dots', '.'], ['brackets', ' )']])('takes a long run of %s in its stride', (_name, run) => {
    const long = run.repeat(200_000);
    expect(barePhrase(`Name${long}x`) === `Name${long}x`).toBe(true);
    expect(barePhrase(`Name${long}`)).toBe('Name');
  });
});

describe('phraseFinder and cutsWord', () => {
  const found = (phrase: string, text: string) => phraseFinder(phrase)(text).map(({ start, end }) => text.slice(start, end));

  it('finds a short name as a word, beside punctuation too, and never inside a longer one', () => {
    expect(found('לוי', 'דנה לוי, (לוי) והלויים')).toEqual(['לוי', 'לוי']);
  });

  it('finds a longer phrase anywhere', () => {
    expect(found('Nomvar', 'Nomvar and Nomvar’s, NomvarX')).toHaveLength(3);
  });

  it('knows a range that starts or ends inside a word', () => {
    expect(cutsWord('Holidays', { start: 0, end: 7 })).toBe(true);
    expect(cutsWord('(Holiday)', { start: 1, end: 8 })).toBe(false);
  });
});
