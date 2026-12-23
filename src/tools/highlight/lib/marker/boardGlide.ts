/** The board every page sits on: moving it with `translate` moves the pages without a scroll, and its CSS transition eases it. */
export const findBoard = () => document.querySelector<HTMLElement>('[data-fullscreen-part="board"]');

/** How far an element is moved with `translate` right now, counting a move still in flight. */
export function movedBy(element: HTMLElement): { x: number; y: number } {
  const [x, y] = getComputedStyle(element).translate.split(' ');
  return { x: parseFloat(x ?? '') || 0, y: parseFloat(y ?? '') || 0 };
}
