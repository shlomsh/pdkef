import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { signatureFor } from './signatures';

const css = readFileSync('src/components/HeroDemo/HeroDemo.module.css', 'utf8');

describe('the demo signature', () => {
  it('writes the Hebrew name one stroke of the pen at a time, each with a turn of its own', () => {
    const { lines } = signatureFor('he');
    // A path with two pen lines in it would draw both at once.
    for (const line of lines) expect(line.match(/M/g)).toHaveLength(1);
    const turns = [...css.matchAll(/\.sig-letters path:nth-child\((\d+)\)/g)].map(([, n]) => Number(n));
    expect(turns).toEqual(lines.slice(1).map((_, i) => i + 2));
  });

  it('is one pen line in the editions that sign Elena', () => {
    expect(signatureFor('en').lines).toHaveLength(1);
    expect(signatureFor('id')).toBe(signatureFor('en'));
  });
});
