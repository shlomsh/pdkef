import { describe, expect, it } from 'vitest';
import { neighbourUnderPress, type PressRect } from './pressOwner.ts';

const box = (left: number, top: number, width: number, height: number): PressRect =>
  ({ left, top, right: left + width, bottom: top + height });

// A thin selected box, 140x8, with an 8px square handle on the middle of each edge.
const own = box(100, 100, 140, 8);
const handles = [box(166, 96, 8, 8), box(166, 104, 8, 8), box(96, 100, 8, 8), box(236, 100, 8, 8)];
const owner = (x: number, y: number, ...rects: PressRect[]) =>
  neighbourUnderPress({ point: { x, y }, own, handles, neighbours: rects.map((rect, i) => ({ id: i, rect })) })?.id ?? null;

describe('neighbourUnderPress', () => {
  it.each([
    ['above', 170, 85, box(100, 74, 140, 16)],
    ['below', 170, 120, box(100, 118, 140, 16)],
    ['beside', 250, 104, box(248, 96, 60, 16)],
  ])('gives a press inside a neighbour %s to the neighbour', (_side, x, y, rect) => {
    expect(owner(x, y, rect)).toBe(0);
  });

  it('keeps a press in the gap between the two', () => {
    expect(owner(170, 93, box(100, 74, 140, 16))).toBeNull();
  });

  it('keeps a press with no neighbour', () => {
    expect(owner(170, 85)).toBeNull();
  });

  it('keeps a press inside the selected element where a neighbour overlaps it', () => {
    expect(owner(130, 102, box(100, 90, 140, 16))).toBeNull();
  });

  it('gives the rest of an overlapping neighbour to the neighbour', () => {
    expect(owner(130, 92, box(100, 86, 140, 16))).toBe(0);
  });

  // Text typed over a whiteout, a small box on a large one: the one underneath is not a neighbour.
  it.each([
    ['all around it', box(60, 60, 220, 90)],
    ['that it sticks out of', box(60, 60, 140, 90)],
  ])('keeps its halo over an element underneath, %s', (_how, under) => {
    expect(owner(170, 85, under)).toBeNull();
    expect(owner(170, 85, under, box(100, 74, 140, 16))).toBe(1);
  });

  it('keeps a press on a visible handle that sits over a neighbour', () => {
    expect(owner(170, 97, box(100, 84, 140, 16))).toBeNull();
  });

  // Redact sets a small box's dots just outside it, where the next line's box is. A short Sign text's stand clear too, and stay its own.
  it('gives a press on a handle that stands clear of its element to the neighbour only where those give way', () => {
    const under = { rect: box(100, 113, 140, 8) };
    const press = (clearHandlesYield?: boolean, neighbours = [under]) =>
      neighbourUnderPress({ point: { x: 170, y: 118 }, own, handles: [box(166, 114, 8, 8)], neighbours, clearHandlesYield });
    expect(press(true)).toBe(under);
    expect(press(true, [])).toBeNull();
    expect(press()).toBeNull();
  });

  it('gives a press where two neighbours overlap to the topmost', () => {
    expect(owner(170, 85, box(100, 74, 140, 16), box(100, 70, 140, 20))).toBe(0);
  });
});
