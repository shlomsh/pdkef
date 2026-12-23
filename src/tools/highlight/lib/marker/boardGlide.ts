/** The board every page sits on: moving it with `translate` moves the pages without a scroll, and its CSS transition eases it. */
export const findBoard = () => document.querySelector<HTMLElement>('[data-fullscreen-part="board"]');

/** How far the board is moved right now, counting a move still in flight. */
export function boardMoved(board: HTMLElement): { x: number; y: number } {
  const [x, y] = getComputedStyle(board).translate.split(' ');
  return { x: parseFloat(x ?? '') || 0, y: parseFloat(y ?? '') || 0 };
}
