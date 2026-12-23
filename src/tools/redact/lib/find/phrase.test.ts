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

  it.each([['dashes', ' -'], ['dots', '.'], ['brackets', ' )']])('stays quick on a long run of %s', (_name, run) => {
    const long = run.repeat(20_000);
    const from = performance.now();
    expect(barePhrase(`Name${long}x`)).toBe(`Name${long}x`);
    expect(barePhrase(`Name${long}`)).toBe('Name');
    expect(performance.now() - from).toBeLessThan(1000);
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
