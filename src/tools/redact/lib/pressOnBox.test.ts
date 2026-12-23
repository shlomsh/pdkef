import { describe, expect, it } from 'vitest';
import { pressOnBox } from './pressOnBox.ts';

const at = (y: number) => ({ clientX: 60, clientY: y }) as MouseEvent;
const box = (selected: boolean) => ({
  hasAttribute: (name: string) => selected && name === 'data-selected',
  getBoundingClientRect: () => ({ left: 50, top: 50, right: 150, bottom: 60 }),
}) as unknown as Element;

describe('pressOnBox', () => {
  it.each([
    ['inside an unselected box', false, 55, true],
    ['just below an unselected box', false, 63, false],
    ['on what stands around a selected box', true, 63, true],
  ])('%s', (_where, selected, y, want) => {
    expect(pressOnBox(box(selected), at(y))).toBe(want);
  });
});
