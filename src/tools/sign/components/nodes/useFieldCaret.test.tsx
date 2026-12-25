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
  const { caretIndex, caretEvents } = useFieldCaret(inputRef, { comb: true, drawn: false });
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
      const { textCaret, caretEvents } = useFieldCaret(inputRef, { comb: false, drawn: true });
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

  it('hands the caret back on the second touch of a double-tap, before iOS selects the word, and never on a single one', () => {
    vi.useFakeTimers();
    try {
      let latest: number | null = null;
      function TallHost() {
        const inputRef = useRef<HTMLInputElement | null>(null);
        const { textCaret, caretEvents } = useFieldCaret(inputRef, { comb: false, drawn: true });
        latest = textCaret;
        return <input ref={inputRef} {...caretEvents} />;
      }
      host = mount(<TallHost />);
      const input = host.querySelector('input') as HTMLInputElement;
      act(() => {
        input.value = 'Ann';
        input.focus();
        input.setSelectionRange(3, 3);
        document.dispatchEvent(new Event('selectionchange'));
      });
      const touch = () => act(() => { input.dispatchEvent(new Event('touchstart')); });
      const pass = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
      pass(1000);
      touch();
      expect(latest).toBe(3);
      pass(1000);
      expect(latest, 'a tap, with no touchend').toBe(3);
      touch();
      pass(200);
      touch();
      expect(latest, 'the second touch').toBeNull();
      pass(800);
      expect(latest, 'nothing was selected').toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the browser its caret in a face whose own fits', () => {
    let latest: number | null = 0;
    function ShortHost() {
      const inputRef = useRef<HTMLInputElement | null>(null);
      const { textCaret, caretEvents } = useFieldCaret(inputRef, { comb: false, drawn: false });
      latest = textCaret;
      return <input ref={inputRef} {...caretEvents} />;
    }
    host = mount(<ShortHost />);
    act(() => (host.querySelector('input') as HTMLInputElement).focus());
    expect(latest).toBeNull();
  });
});
