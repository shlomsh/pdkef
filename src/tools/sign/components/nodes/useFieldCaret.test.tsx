import { render, type ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { useFieldCaret } from './useFieldCaret.ts';

/**
 * A minimal host that wires the hook to a real `<input>`, the same way
 * FieldSlot.tsx and TextNode.tsx do, so `sync()` reads a real
 * `document.activeElement`/`selectionStart` rather than a mock.
 */
function CaretHost({ onCaretIndex }: { onCaretIndex: (index: number | null) => void }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { caretIndex, caretEvents } = useFieldCaret(inputRef, true);
  onCaretIndex(caretIndex);
  return (
    <input
      ref={inputRef}
      onFocus={caretEvents.onFocus}
      onSelect={caretEvents.onSelect}
      onKeyUp={caretEvents.onKeyUp}
      onClick={caretEvents.onClick}
      onBlur={caretEvents.onBlur}
    />
  );
}

function mount(vnode: ComponentChildren): HTMLDivElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    render(vnode, host);
  });
  return host;
}

describe('useFieldCaret', () => {
  let host = document.createElement('div');

  afterEach(() => {
    if (host.isConnected) {
      act(() => render(null, host));
      document.body.removeChild(host);
    }
  });

  it('reports the grapheme count, not the UTF-16 code-unit offset, for a base+combining-mark string', () => {
    // "שָׁלוֹם" splits into 4 grapheme clusters (combCharacters, comb.js):
    // ['שָׁ', 'ל', 'וֹ', 'ם'] - the first cluster alone is 3 UTF-16 code
    // units (shin + two combining marks). Placing the caret right after it
    // (selectionStart 3) must land on cell index 1 (one grapheme consumed),
    // not 3 (the raw code-unit offset) - fails before the fix, where the
    // hook published selectionStart itself.
    let latestCaretIndex: number | null = null;
    host = mount(<CaretHost onCaretIndex={(index) => { latestCaretIndex = index; }} />);
    const input = host.querySelector('input') as HTMLInputElement;

    act(() => {
      input.value = 'שָׁלוֹם';
      input.focus();
      input.selectionStart = 3;
      input.dispatchEvent(new Event('select', { bubbles: true }));
    });

    expect(latestCaretIndex).toBe(1);
  });

  it('reports a plain ASCII offset unchanged (no combining marks to collapse)', () => {
    let latestCaretIndex: number | null = null;
    host = mount(<CaretHost onCaretIndex={(index) => { latestCaretIndex = index; }} />);
    const input = host.querySelector('input') as HTMLInputElement;

    act(() => {
      input.value = '12345';
      input.focus();
      input.selectionStart = 2;
      input.dispatchEvent(new Event('select', { bubbles: true }));
    });

    expect(latestCaretIndex).toBe(2);
  });

  it('reports null once the input is blurred', () => {
    let latestCaretIndex: number | null = null;
    host = mount(<CaretHost onCaretIndex={(index) => { latestCaretIndex = index; }} />);
    const input = host.querySelector('input') as HTMLInputElement;

    act(() => {
      input.value = '123';
      input.focus();
      input.selectionStart = 1;
      input.dispatchEvent(new Event('select', { bubbles: true }));
    });
    expect(latestCaretIndex).toBe(1);

    act(() => {
      input.blur();
    });
    expect(latestCaretIndex).toBeNull();
  });

  it('gives a plain field its offset, and none while a range is selected, so iOS colours the handles', () => {
    let latest: number | null = null;
    function PlainHost() {
      const inputRef = useRef<HTMLInputElement | null>(null);
      const { textCaret, caretEvents } = useFieldCaret(inputRef, false);
      latest = textCaret;
      return <input ref={inputRef} {...caretEvents} />;
    }
    host = mount(<PlainHost />);
    const input = host.querySelector('input') as HTMLInputElement;
    expect(latest).toBeNull();

    const select = (start: number, end: number) => act(() => {
      input.setSelectionRange(start, end);
      document.dispatchEvent(new Event('selectionchange'));
    });
    act(() => {
      input.value = 'Ann Lee';
      input.focus();
    });
    select(3, 3);
    expect(latest).toBe(3);
    select(0, 3);
    expect(latest).toBeNull();
    select(4, 4);
    expect(latest).toBe(4);
    act(() => input.blur());
    expect(latest).toBeNull();
  });

  it('gives way to the iPhone cursor while a finger is held, and comes back when it lifts or iOS keeps the touch', () => {
    vi.useFakeTimers();
    try {
      let latest: number | null = null;
      function PlainHost() {
        const inputRef = useRef<HTMLInputElement | null>(null);
        const { textCaret, caretEvents } = useFieldCaret(inputRef, false);
        latest = textCaret;
        return <input ref={inputRef} {...caretEvents} />;
      }
      host = mount(<PlainHost />);
      const input = host.querySelector('input') as HTMLInputElement;
      act(() => {
        input.value = 'Ann';
        input.focus();
        input.setSelectionRange(3, 3);
        document.dispatchEvent(new Event('selectionchange'));
      });
      const touch = (type: string) => act(() => { input.dispatchEvent(new Event(type)); });
      const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

      touch('touchstart');
      pass(100);
      touch('touchend');
      pass(1000);
      expect(latest, 'a tap never hides it').toBe(3);

      touch('touchstart');
      pass(400);
      expect(latest, 'held').toBeNull();
      touch('touchend');
      expect(latest, 'lifted').toBe(3);

      touch('touchstart');
      pass(400);
      touch('touchcancel');
      pass(800);
      act(() => { document.dispatchEvent(new Event('selectionchange')); });
      pass(800);
      expect(latest, 'iOS is still moving the caret').toBeNull();
      pass(300);
      expect(latest, 'the caret has come to rest').toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
