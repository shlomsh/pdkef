import { describe, expect, it } from 'vitest';
import { presetLinkFor, readPresetKB } from './presetLink';

// The bounds in presetLink.ts: the image picker's minimum, and about 100 MB.
const MIN_PRESET_KB = 5;
const MAX_PRESET_KB = 100_000;

describe('readPresetKB', () => {
  it('reads a whole number of KB from ?kb=', () => {
    expect(readPresetKB('?kb=200')).toBe(200);
    expect(readPresetKB('?utm_source=school&kb=500')).toBe(500);
  });

  it('takes the bounds themselves', () => {
    expect(readPresetKB(`?kb=${MIN_PRESET_KB}`)).toBe(MIN_PRESET_KB);
    expect(readPresetKB(`?kb=${MAX_PRESET_KB}`)).toBe(MAX_PRESET_KB);
  });

  it.each([
    [''],
    ['?'],
    ['?kb='],
    ['?kb=abc'],
    ['?kb=200kb'],
    ['?kb=1.5'],
    ['?kb=-200'],
    ['?kb=0'],
    [`?kb=${MIN_PRESET_KB - 1}`],
    [`?kb=${MAX_PRESET_KB + 1}`],
    ['?kb=1e3'],
    ['?kb= 200'],
    ['?size=200'],
  ])('ignores %j', (search) => {
    expect(readPresetKB(search)).toBeNull();
  });
});

describe('presetLinkFor', () => {
  it('is the page address with ?kb= and nothing else', () => {
    expect(presetLinkFor('https://pdkef.com', '/compress/', 200)).toBe('https://pdkef.com/compress/?kb=200');
    expect(presetLinkFor('https://pdkef.com', '/he/compress/', 100)).toBe('https://pdkef.com/he/compress/?kb=100');
  });

  it('round-trips through readPresetKB', () => {
    const link = new URL(presetLinkFor('https://pdkef.com', '/compress-image/', 50));
    expect(readPresetKB(link.search)).toBe(50);
  });
});
