import { describe, expect, it } from 'vitest';
import { MOUSE_WOBBLE_PX, movedPress, pressWasDrag, type ElementPress } from './elementPress.ts';

const HOLD = 500;
const press = (slop: number): ElementPress => ({ x: 100, y: 200, time: 1000, slop, moved: 0 });
/** Whether a press moved through `points` and let go `heldMs` after it began was a drag. */
const dragged = (slop: number, points: [number, number][], heldMs = 100) =>
  pressWasDrag(points.reduce<ElementPress | null>((now, [x, y]) => movedPress(now, x, y), press(slop)), 1000 + heldMs, HOLD);

describe('a press on an element', () => {
  it('a quick mouse click may wobble 3px in any direction, and a fourth makes it a drag', () => {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      expect(dragged(MOUSE_WOBBLE_PX, [[100 + 3 * dx, 200 + 3 * dy]])).toBe(false);
      expect(dragged(MOUSE_WOBBLE_PX, [[100 + 4 * dx, 200 + 4 * dy]])).toBe(true);
    }
  });

  it('held for half a second, one pixel is a nudge, and no movement is still a click', () => {
    expect(dragged(MOUSE_WOBBLE_PX, [[101, 200]], HOLD - 1)).toBe(false);
    expect(dragged(MOUSE_WOBBLE_PX, [[101, 200]], HOLD)).toBe(true);
    expect(dragged(MOUSE_WOBBLE_PX, [[100, 200]], HOLD)).toBe(false);
  });

  it('with no slop, as on a resize handle, it is a drag from the first whole pixel', () => {
    expect(dragged(0, [[100, 200]])).toBe(false);
    expect(dragged(0, [[101, 200]])).toBe(true);
  });

  it('the fraction of a pixel only a pointer move reports is not movement', () => {
    expect(dragged(0, [[100.9, 200.9]])).toBe(false);
    expect(dragged(0, [[99.9, 200]])).toBe(true);
  });

  it('a finger may tremble inside its own slop and still be tapping', () => {
    expect(dragged(8, [[108, 192]])).toBe(false);
    expect(dragged(8, [[109, 200]])).toBe(true);
  });

  it('stays a drag when it comes back to where it began', () => {
    expect(dragged(8, [[160, 200], [100, 200]])).toBe(true);
  });

  it('is nothing for a press that did not begin on an element', () => {
    expect(movedPress(null, 500, 500)).toBeNull();
    expect(pressWasDrag(null, 1000, HOLD)).toBe(false);
  });
});
