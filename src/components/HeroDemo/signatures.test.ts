import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { signatureFor } from './signatures';

const css = readFileSync('src/components/HeroDemo/HeroDemo.module.css', 'utf8');

describe('the demo signature', () => {
  it('writes the Hebrew name one stroke of the pen at a time, each with a turn of its own', () => {
    const { lines } = signatureFor('he');
    // A path with two pen lines in it would draw both at once.
    for (const line of lines) expect(line.match(/M/g)).toHaveLength(1);
    // Eight strokes take turns 0 to 7 of twelve; the last writes from two thirds to the end.
    const turns = [...css.matchAll(/\.sig-letters path:nth-child\((\d+)\) \{ --turn: (\d+); \}/g)].map(([, n, turn]) => [Number(n), Number(turn)]);
    expect(turns).toEqual(lines.slice(1, -1).map((_, i) => [i + 2, i + 1]));
    expect(css).toContain(`.sig-letters path:nth-child(${lines.length}) { --written: calc(var(--p-sign, 1) * 3 - 2); }`);
  });

  it('is one pen line in the editions that sign Elena', () => {
    expect(signatureFor('en').lines).toHaveLength(1);
    expect(signatureFor('id')).toBe(signatureFor('en'));
  });
});
