import { describe, expect, it, vi } from 'vitest';
import { FILL_INPUT_ATTR, FILL_KEY_ATTR, TICK_BOX_ATTR } from './fillTypes.ts';
import { focusFillInput, focusNextFillInput, focusPreviousStop, keepFillFocus } from './fillDom.ts';

/**
 * Fake fill inputs, not jsdom: `fillInputs(root)` only reads `root.querySelectorAll`, `getAttribute`
 * and calls `focus`/`blur` on the result, so a plain object stands in for the element and `focus` is
 * spied on to see whether `preventScroll` was passed.
 */
function fakeInput(key: string) {
  return {
    getAttribute: (attr: string) => (attr === FILL_KEY_ATTR ? key : FILL_INPUT_ATTR),
    focus: vi.fn(),
    blur: vi.fn(),
  };
}

/** A tick box's stop: no fill key, only its own. */
function fakeBox(key: string) {
  return { ...fakeInput(key), getAttribute: (attr: string) => (attr === TICK_BOX_ATTR ? key : null) };
}

function fakeRoot(inputs: { getAttribute: (attr: string) => string | null }[]) {
  return { querySelectorAll: () => inputs } as unknown as ParentNode;
}

describe('focusNextFillInput', () => {
  it('focuses the next input with no preventScroll, so the platform can scroll it into view', () => {
    const first = fakeInput('a');
    const second = fakeInput('b');
    focusNextFillInput('a', fakeRoot([first, second]));

    expect(second.focus).toHaveBeenCalledTimes(1);
    expect(second.focus.mock.calls[0]).toHaveLength(0);
    expect(first.focus).not.toHaveBeenCalled();
  });

  it('blurs the last input instead of focusing a next one', () => {
    const first = fakeInput('a');
    const last = fakeInput('b');
    focusNextFillInput('b', fakeRoot([first, last]));

    expect(last.blur).toHaveBeenCalledTimes(1);
    expect(first.focus).not.toHaveBeenCalled();
    expect(last.focus).not.toHaveBeenCalled();
  });
});

describe('tick boxes among the fields (PDK-122)', () => {
  it('next goes past a box to the next field, from a field or from a box', () => {
    const [a, box, b] = [fakeInput('a'), fakeBox('box:1'), fakeInput('b')];
    focusNextFillInput('a', fakeRoot([a, box, b]));
    focusNextFillInput('box:1', fakeRoot([a, box, b]));
    expect(box.focus).not.toHaveBeenCalled();
    expect(b.focus).toHaveBeenCalledTimes(2);
  });

  it('next from a field with only boxes after it ends typing', () => {
    const [a, box] = [fakeInput('a'), fakeBox('box:1')];
    focusNextFillInput('a', fakeRoot([a, box]));
    expect(a.blur).toHaveBeenCalledTimes(1);
  });

  it('back stops at a box too, and says when there is nothing before', () => {
    const [box, a] = [fakeBox('box:1'), fakeInput('a')];
    expect(focusPreviousStop('a', fakeRoot([box, a]))).toBe(true);
    expect(box.focus).toHaveBeenCalledTimes(1);
    expect(focusPreviousStop('box:1', fakeRoot([box, a]))).toBe(false);
  });
});

describe('focusFillInput', () => {
  it('still focuses the tapped input with preventScroll', () => {
    const target = fakeInput('a');
    const found = focusFillInput('a', fakeRoot([target]));

    expect(found).toBe(true);
    expect(target.focus).toHaveBeenCalledWith({ preventScroll: true });
  });
});

describe('keepFillFocus', () => {
  function fakeMouseEvent(target: { closest: (selector: string) => unknown }) {
    return { target, preventDefault: vi.fn() } as unknown as MouseEvent & { preventDefault: ReturnType<typeof vi.fn> };
  }

  it('prevents default for a plain button, so the fill input keeps focus', () => {
    const button = { closest: () => null };
    const event = fakeMouseEvent(button);

    keepFillFocus(event);

    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('leaves a text-entry control (font search, colour input) alone', () => {
    const input = { closest: (selector: string) => (selector === 'input, select, textarea' ? input : null) };
    const event = fakeMouseEvent(input);

    keepFillFocus(event);

    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});
