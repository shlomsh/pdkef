import { describe, expect, it } from 'vitest';
import { isTwin } from './twins.ts';

type TwinCandidate = Parameters<typeof isTwin>[0];

const text = (x: number, width = 20, height = 12, pageIndex = 0): TwinCandidate => (
  { kind: 'text', pageIndex, bbox: { x, y: 700, width, height } }
);
const image = (imageRef: string | undefined, x = 10): TwinCandidate => (
  { kind: 'image', pageIndex: 0, bbox: { x, y: 10, width: 200, height: 100 }, imageRef }
);

describe('isTwin', () => {
  it('matches two texts drawn in the same place', () => {
    expect(isTwin(text(72), text(72))).toBe(true);
  });

  it('matches copies 0.3 pt apart', () => {
    expect(isTwin(text(72), text(72.3))).toBe(true);
  });

  it('keeps two neighbouring narrow letters apart', () => {
    expect(isTwin(text(72, 0.8), text(72.8, 0.8))).toBe(false);
  });

  it('never allows more than 1 pt', () => {
    expect(isTwin(text(72, 80, 40), text(73.5, 80, 40))).toBe(false);
  });

  it('looks at all four sides', () => {
    expect(isTwin(text(72, 20), text(72, 25))).toBe(false);
    expect(isTwin(text(72, 20, 12), text(72, 20, 16))).toBe(false);
  });

  it('matches the same picture drawn twice, not two pictures in one place', () => {
    expect(isTwin(image('5 0 R'), image('5 0 R'))).toBe(true);
    expect(isTwin(image('5 0 R'), image('6 0 R'))).toBe(false);
    expect(isTwin(image(undefined), image(undefined))).toBe(false);
  });

  it('never matches a mark, or two different kinds', () => {
    const mark: TwinCandidate = { ...text(72), kind: 'mark' };
    expect(isTwin(mark, mark)).toBe(false);
    expect(isTwin(text(72), { ...text(72), kind: 'image', imageRef: '5 0 R' })).toBe(false);
  });

  it('takes a piece of a Form drawn more than once only along with a piece of that Form', () => {
    const page = { ...text(72), formPath: [] };
    const inF = { ...text(72), formPath: ['5 0 R'], repeatDepth: 1 };
    const inGInF = { ...text(72), formPath: ['5 0 R', '6 0 R'], repeatDepth: 2 };
    expect(isTwin(page, inF)).toBe(false);
    expect(isTwin(inF, page)).toBe(true);
    expect(isTwin(inF, inF)).toBe(true);
    expect(isTwin(inF, inGInF)).toBe(false);
    expect(isTwin(inGInF, inF)).toBe(true);
  });

  it('never matches across pages or without a box', () => {
    expect(isTwin(text(72), text(72, 20, 12, 1))).toBe(false);
    expect(isTwin({ kind: 'text', pageIndex: 0 }, { kind: 'text', pageIndex: 0 })).toBe(false);
  });
});
