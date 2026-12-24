import { describe, expect, it } from 'vitest';
import { coverInUse, coverStyleFor, coverStyleOf, pickCover } from './lastCover.ts';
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

describe('coverStyleOf (PDK-179)', () => {
  const at = { id: 'x', pageIndex: 0, left: 1, top: 1, width: 1, height: 1 };
  it.each([
    ['a blur box', { ...at, type: 'blur', strength: 0.8 }, { type: 'blur', strength: 0.8 }],
    ['a blur stroke, as a brushed blur box', { ...at, type: 'blurStroke', strength: 0.3, points: [], sizePt: 4 }, { type: 'blur', strength: 0.3, brushed: true }],
    ['a brushed blur box', { ...at, type: 'blur', strength: 0.3, roundEnds: [0.1, 0] }, { type: 'blur', strength: 0.3, brushed: true }],
    ['a blackout in its colour', { ...at, type: 'blackout', color: '#112233' }, { type: 'blackout', color: '#112233' }],
    ['a whiteout following the page', { ...at, type: 'whiteout', color: '#fafafa', colorMode: 'auto' }, { type: 'whiteout', color: '#fafafa', colorMode: 'auto' }],
    ['a whiteout stroke, as a brushed whiteout box', { ...at, type: 'whiteoutStroke', color: '#eeeeee', points: [], sizePt: 4 }, { type: 'whiteout', color: '#eeeeee', brushed: true }],
  ] as const)('copies %s', (_label, mark, style) => {
    expect(coverStyleOf(mark as never)).toEqual(style);
  });
});
