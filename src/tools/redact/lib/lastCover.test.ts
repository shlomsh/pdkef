import { describe, expect, it } from 'vitest';
import { coverInUse, coverStyleFor } from './lastCover.ts';
import type { RedactElement } from './redactElements.ts';

const box = (id: string, look: object) => ({ id, pageIndex: 0, left: 1, top: 1, width: 5, height: 2, ...look }) as RedactElement;
const white = box('white', { type: 'whiteout', color: '#fdfdfd', colorMode: 'auto' });
const black = box('black', { type: 'blackout', color: '#000000' });
const removed = box('removed', { type: 'delete' });

describe('coverInUse', () => {
  it('is Blackout in a fresh file, then the last cover made; a deletion covers nothing', () => {
    expect(coverInUse([], null)).toBe('blackout');
    expect(coverInUse([black, white, removed], null)).toBe('whiteout');
  });

  it('is the one picked until a cover is made after it, and again once that one is undone', () => {
    const picked = { type: 'blur', after: 'black' } as const;
    expect(coverInUse([black], picked)).toBe('blur');
    expect(coverInUse([black, removed], picked)).toBe('blur');
    expect(coverInUse([black, white], picked)).toBe('whiteout');
    expect(coverInUse([], { type: 'blur', after: undefined })).toBe('blur');
  });
});

describe('coverStyleFor', () => {
  it('copies the last Whiteout: its own colour, or following each page', () => {
    expect(coverStyleFor('whiteout', [], 0.3)).toEqual({ type: 'whiteout', colorMode: 'auto' });
    expect(coverStyleFor('whiteout', [white, black], 0.3)).toEqual({ type: 'whiteout', colorMode: 'auto' });
    expect(coverStyleFor('whiteout', [white, box('beige', { type: 'whiteout', color: '#ffeecc' })], 0.3)).toEqual({ type: 'whiteout', color: '#ffeecc' });
  });

  it('is black for Blackout, and as strong as the strength in use for Blur', () => {
    expect(coverStyleFor('blackout', [white], 0.3)).toEqual({ type: 'blackout', color: '#000000' });
    expect(coverStyleFor('blur', [white], 0.3)).toEqual({ type: 'blur', strength: 0.3 });
  });
});
