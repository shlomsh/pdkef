import { describe, expect, it } from 'vitest';
import { coverInUse, coverStyleFor, pickCover } from './lastCover.ts';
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
    const picked = pickCover('blur', [black]);
    expect(coverInUse([black], picked)).toBe('blur');
    expect(coverInUse([black, removed], picked)).toBe('blur');
    expect(coverInUse([black, white], picked)).toBe('whiteout');
    expect(coverInUse([], pickCover('blur', []))).toBe('blur');
  });

  it('is still the one picked after a cover that was there is taken away', () => {
    const other = box('other', { type: 'blur', strength: 0.3 });
    expect(coverInUse([black], pickCover('whiteout', [black, other]))).toBe('whiteout');
  });
});

describe('coverStyleFor', () => {
  it('copies the last Whiteout: its own colour, or following each page', () => {
    expect(coverStyleFor('whiteout', [], 0.3)).toEqual({ type: 'whiteout', colorMode: 'auto' });
    expect(coverStyleFor('whiteout', [white, black], 0.3)).toEqual({ type: 'whiteout', colorMode: 'auto' });
    expect(coverStyleFor('whiteout', [white, box('beige', { type: 'whiteout', color: '#ffeecc' })], 0.3)).toEqual({ type: 'whiteout', color: '#ffeecc' });
  });

  it('looks like the brush after a brush stroke, and follows the page: its white is the brush\'s own', () => {
    const stroke = { id: 'stroke', pageIndex: 0, type: 'whiteoutStroke', left: 1, top: 1, width: 5, height: 2, color: '#ffffff', sizePt: 4, points: [[1, 1], [6, 3]] } as RedactElement;
    expect(coverStyleFor('whiteout', [white, stroke], 0.3)).toEqual({ type: 'whiteout', colorMode: 'auto', brushed: true });
    expect(coverStyleFor('whiteout', [stroke, white], 0.3)).toEqual({ type: 'whiteout', colorMode: 'auto' });
    expect(coverStyleFor('blur', [{ ...stroke, type: 'blurStroke' } as RedactElement, white], 0.3)).toEqual({ type: 'blur', strength: 0.3, brushed: true });
  });

  it('is black for Blackout, and as strong as the strength in use for Blur', () => {
    expect(coverStyleFor('blackout', [white], 0.3)).toEqual({ type: 'blackout', color: '#000000' });
    expect(coverStyleFor('blur', [white], 0.3)).toEqual({ type: 'blur', strength: 0.3 });
  });
});
