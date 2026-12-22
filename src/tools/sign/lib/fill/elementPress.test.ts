import { describe, expect, it } from 'vitest';
import { movedPress, type ElementPress } from './elementPress.ts';

const press = (slop: number): ElementPress => ({ x: 100, y: 200, slop, dragged: false });

describe('movedPress', () => {
  it('a mouse press is a drag from the first whole pixel, in any direction', () => {
    expect(movedPress(press(0), 100, 200)?.dragged).toBe(false);
    for (const [x, y] of [[101, 200], [99, 200], [100, 201], [100, 199]]) expect(movedPress(press(0), x, y)?.dragged).toBe(true);
  });

  it('the fraction of a pixel only a pointer move reports is not movement', () => {
    expect(movedPress(press(0), 100.9, 200.9)?.dragged).toBe(false);
    expect(movedPress(press(0), 99.9, 200)?.dragged).toBe(true);
  });

  it('a finger may tremble inside its slop and still be tapping', () => {
    expect(movedPress(press(8), 108, 192)?.dragged).toBe(false);
    expect(movedPress(press(8), 109, 200)?.dragged).toBe(true);
  });

  it('stays a drag when it comes back to where it began', () => {
    const away = movedPress(press(8), 160, 200);
    expect(movedPress(away, 100, 200)?.dragged).toBe(true);
  });

  it('is nothing for a press that did not begin on an element', () => {
    expect(movedPress(null, 500, 500)).toBeNull();
  });
});
