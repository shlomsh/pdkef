import { describe, expect, it } from 'vitest';
import { cutNameToFit, cutNameText, fullNameOffset } from './outputNameCut.ts';

const LONG = 'merged_redacted_signed_Service_Pages_Income_tax_annual-report-2024_itc1040 (final) (3)';
/** A line that holds this many characters, all of one width. */
const holds = (count: number) => (text: string) => text.length <= count;

describe('cutNameToFit', () => {
  it('leaves a name that fits whole, however long', () => {
    expect(cutNameToFit(LONG, holds(LONG.length))).toEqual({ head: LONG, tail: '' });
    expect(cutNameText(cutNameToFit(LONG, holds(LONG.length)))).toBe(LONG);
  });

  it('keeps 20 characters of the end and gives the head the rest', () => {
    const { head, tail } = cutNameToFit(LONG, holds(41));
    expect(tail).toBe(LONG.slice(-20));
    expect(head).toBe(LONG.slice(0, 20));
  });

  it('fills the room it has', () => {
    for (let room = 3; room < LONG.length; room++) {
      const text = cutNameText(cutNameToFit(LONG, holds(room)));
      expect(text.length).toBeLessThanOrEqual(room);
      // A space dropped beside the ellipsis may leave a character unused.
      expect(text.length).toBeGreaterThanOrEqual(room - 2);
    }
  });

  it('shrinks both ends together in a narrow place, the end keeping more', () => {
    const { head, tail } = cutNameToFit(LONG, holds(14));
    expect(head).toBe('mer');
    expect(tail).toBe('(final) (3)'.slice(-10));
  });

  it('keeps the last character even where nothing fits', () => {
    expect(cutNameText(cutNameToFit(LONG, () => false))).toBe('…)');
  });

  it('never splits an emoji or a letter from its mark, wherever the cut falls', () => {
    for (const name of ['😀'.repeat(30), '\u05D1\u05B0'.repeat(30)]) {
      for (let room = 6; room < name.length; room++) {
        const { head, tail } = cutNameToFit(name, holds(room));
        expect(head.length % 2).toBe(0);
        expect(tail.length % 2).toBe(0);
        expect(head.length + tail.length).toBeGreaterThan(0);
      }
    }
  });

  it('leaves no space beside the ellipsis', () => {
    const name = 'a b c d e f g h i j k l m n o p q r s t u v w x y z';
    for (let room = 4; room < name.length; room++) {
      expect(cutNameText(cutNameToFit(name, holds(room)))).not.toMatch(/\s…|…\s/);
    }
  });

  it('measures a long name a handful of times', () => {
    let calls = 0;
    cutNameToFit('x'.repeat(120), (text) => { calls += 1; return text.length <= 30; });
    expect(calls).toBeLessThanOrEqual(9);
  });
});

describe('fullNameOffset', () => {
  const name = 'one two three four';
  const cut = { head: 'one', tail: 'four' };

  it('maps the head to itself and the tail to the end of the name', () => {
    expect(fullNameOffset(name, cut, 2)).toBe(2);
    expect(name.slice(fullNameOffset(name, cut, 'one…'.length))).toBe('four');
    expect(fullNameOffset(name, cut, 'one…four'.length)).toBe(name.length);
  });

  it('maps every offset of a whole name to itself', () => {
    expect(fullNameOffset(name, { head: name, tail: '' }, 7)).toBe(7);
    expect(fullNameOffset(name, { head: name, tail: '' }, name.length)).toBe(name.length);
  });
});
