import { afterEach, expect, it } from 'vitest';
import { movedBy, findBoard } from './boardGlide.ts';

afterEach(() => { document.body.innerHTML = ''; });

it('reads how far it is moved, and nothing for one in its place', () => {
  expect(findBoard()).toBeNull();
  document.body.innerHTML = '<div data-fullscreen-part="board"></div>';
  const board = findBoard()!;
  expect(movedBy(board)).toEqual({ x: 0, y: 0 });
  board.style.translate = '-12px 68px';
  expect(movedBy(board)).toEqual({ x: -12, y: 68 });
});
