import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OutputName from './OutputName.tsx';

describe('OutputName', () => {
  let container: HTMLElement;
  afterEach(() => {
    render(null, container);
    container.remove();
  });

  function mount(onRename = vi.fn(), extension?: string) {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<OutputName name="merged_a" extension={extension} label="File name, editable" onRename={onRename} />, container));
    return onRename;
  }
  const nameEl = () => container.querySelector('[aria-label][tabindex]') as HTMLElement;
  const begin = () => act(async () => { nameEl().dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  const type = (text: string) => act(async () => { nameEl().textContent = text; });
  const key = (k: string) => act(async () => {
    nameEl().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  });

  it('an Enter that confirms an IME composition does not commit the name', async () => {
    const onRename = mount();
    await begin();
    await type('merged_b');
    await act(async () => {
      nameEl().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }));
    });
    expect(onRename).not.toHaveBeenCalled();
    await key('Enter');
    expect(onRename).toHaveBeenCalledWith('merged_b');
  });

  it('keeps ".pdf" outside the editable span, inside one bdi', () => {
    mount();
    expect(nameEl().getAttribute('contenteditable')).toBe('false');
    expect(nameEl().textContent).toBe('merged_a');
    const ext = container.querySelector('bdi [dir="ltr"]');
    expect(ext?.textContent).toBe('.pdf');
    expect(nameEl().closest('bdi')).toBe(ext?.closest('bdi'));
  });

  it('on a left-to-right page the unit is left to right and the name keeps its own direction', () => {
    mount();
    expect(nameEl().closest('bdi')?.getAttribute('dir')).toBe('ltr');
    expect(nameEl().getAttribute('dir')).toBe('auto');
  });

  it('on a right-to-left page the unit takes its direction from the name, which carries no dir', () => {
    document.documentElement.dir = 'rtl';
    mount();
    document.documentElement.removeAttribute('dir');
    expect(nameEl().closest('bdi')?.hasAttribute('dir')).toBe(false);
    expect(nameEl().hasAttribute('dir')).toBe(false);
  });

  it('click to edit, Enter commits through onRename', async () => {
    const onRename = mount();
    await begin();
    expect(nameEl().getAttribute('contenteditable')).not.toBe('false');
    expect(nameEl().getAttribute('role')).toBe('textbox');
    await type('March invoices');
    await key('Enter');
    expect(onRename).toHaveBeenCalledWith('March invoices');
    expect(nameEl().getAttribute('contenteditable')).toBe('false');
  });

  it.each([
    ['x.pdf', 'x'],
    ['Notes.PDF', 'Notes'],
    ['a.pdf.pdf', 'a.pdf'],
    ['pdf', 'pdf'],
    ['.pdf', ''],
  ])('a typed extension is not doubled: "%s" commits as "%s"', async (typed, expected) => {
    const onRename = mount();
    await begin();
    await type(typed);
    await key('Enter');
    expect(onRename).toHaveBeenCalledWith(expected);
  });

  it('strips the extension prop, not ".pdf", when it differs', async () => {
    const onRename = mount(vi.fn(), '.png');
    await begin();
    await type('photo.PNG');
    await key('Enter');
    expect(onRename).toHaveBeenCalledWith('photo');
    await begin();
    await type('doc.pdf');
    await key('Enter');
    expect(onRename).toHaveBeenLastCalledWith('doc.pdf');
  });

  it('Escape reverts without calling onRename', async () => {
    const onRename = mount();
    await begin();
    await type('Something else');
    await key('Escape');
    expect(onRename).not.toHaveBeenCalled();
    expect(nameEl().textContent).toBe('merged_a');
    expect(nameEl().getAttribute('contenteditable')).toBe('false');
  });

  // Safari fires no blur for the element Escape remounts, as jsdom does here.
  it('Enter commits the edit that follows an Escape', async () => {
    const onRename = mount();
    await begin();
    await key('Escape');
    await begin();
    await type('Something else');
    await key('Enter');
    expect(onRename).toHaveBeenCalledWith('Something else');
  });

  it('an empty commit reverts to the given name and reports an empty string', async () => {
    const onRename = mount();
    await begin();
    await type('  / ');
    await key('Enter');
    expect(onRename).toHaveBeenCalledWith('');
    expect(nameEl().textContent).toBe('merged_a');
  });

  it('shows a non-editable prefix before the name', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<OutputName prefix="extracted_" name="a" label="x" onRename={() => {}} />, container));
    expect(container.textContent).toBe('extracted_a.pdf');
    expect(nameEl().textContent).toBe('a');
  });

  // Outside the isolate, a Hebrew page laid the prefix out on the far side of
  // the name: "num-3.pdf_extracted" for extracted_num-3.pdf (2026-10-22).
  it('keeps the prefix inside the file name isolate, so RTL pages read it in order', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<OutputName prefix="extracted_" name="num-3" label="x" onRename={() => {}} />, container));
    expect(container.querySelector('bdi')?.textContent).toBe('extracted_num-3.pdf');
  });

  const LONG = 'merged_redacted_signed_Service_Pages_Income_tax_annual-report-2024_itc1040 (final) (3)';

  it('shows the whole name in one text node where nothing can be measured', () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<OutputName name={LONG} label="x" onRename={() => {}} />, container));
    expect(nameEl().childNodes.length).toBe(1);
    expect(nameEl().textContent).toBe(LONG);
    expect(nameEl().hasAttribute('title')).toBe(false);
  });

  describe('in a line with room for 40 characters', () => {
    const CHAR = 10;
    let room = 40 * CHAR;
    let onResize = () => {};
    let sheet: HTMLStyleElement;

    beforeEach(() => {
      room = 40 * CHAR;
      sheet = document.head.appendChild(document.createElement('style'));
      sheet.textContent = 'bdi { display: flex }';
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no layout; every character is 10px and the file name's box takes its width, up to the room.
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const natural = this.textContent!.length * CHAR;
        const width = this.tagName === 'BDI' ? Math.min(parseFloat((this as HTMLElement).style.width) || natural, room) : natural;
        return new DOMRect(0, 0, width, 20);
      });
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom never calls a ResizeObserver back.
      vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { onResize = cb; } observe() {} disconnect() {} });
    });
    afterEach(() => {
      sheet.remove();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      delete (document as { caretRangeFromPoint?: unknown }).caretRangeFromPoint;
    });

    const mountLong = (props: { name?: string; onRename?: (next: string) => void } = {}) => {
      container = document.createElement('div');
      document.body.appendChild(container);
      act(() => render(<OutputName name={LONG} label="x" onRename={() => {}} {...props} />, container));
    };
    const CUT = `${LONG.slice(0, 15)}…${LONG.slice(-20)}`; // 36, and 4 for ".pdf"

    // Two nodes were two bidi paragraphs: a Hebrew name showed its halves swapped (PDK-183).
    it('cuts a long name in the middle, in one text node, and keeps the whole name in the title', () => {
      mountLong();
      expect(nameEl().childNodes.length).toBe(1);
      expect(nameEl().textContent).toBe(CUT);
      expect(nameEl().getAttribute('title')).toBe(LONG);
    });

    it('says the whole name to a screen reader while it is cut, and only then', async () => {
      mountLong();
      expect(nameEl().getAttribute('aria-label')).toBe(`x: ${LONG}`);
      await begin();
      expect(nameEl().getAttribute('aria-label')).toBe('x');
    });

    it('leaves a name that fits as it is, over 28 characters too', () => {
      const name = 'redacted_הצהרת בריאות - דנה לוי 2021';
      mountLong({ name });
      expect(nameEl().textContent).toBe(name);
      expect(nameEl().hasAttribute('title')).toBe(false);
      expect(nameEl().closest('bdi')?.getAttribute('style')).toBeFalsy();
    });

    it('fits the name again when the room changes, both ways', () => {
      mountLong();
      room = 200 * CHAR;
      act(() => onResize());
      expect(nameEl().textContent).toBe(LONG);
      expect(nameEl().closest('bdi')?.getAttribute('style')).toBeFalsy();
      room = 40 * CHAR;
      act(() => onResize());
      expect(nameEl().textContent).toBe(CUT);
    });

    it('does not cut a name that wraps', () => {
      sheet.textContent = 'bdi { display: inline }';
      mountLong();
      expect(nameEl().textContent).toBe(LONG);
    });

    it('a click in the tail puts the caret at the same letter of the full name', async () => {
      mountLong();
      Object.assign(document, {
        caretRangeFromPoint: () => {
          const range = document.createRange();
          range.setStart(nameEl().firstChild!, CUT.indexOf('(final)'));
          return range;
        },
      });
      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      await act(async () => { nameEl().dispatchEvent(press); });
      expect(nameEl().childNodes.length).toBe(1);
      expect(nameEl().textContent).toBe(LONG);
      expect(window.getSelection()?.anchorOffset).toBe(LONG.indexOf('(final)'));
      // The browser's own caret would land by position, in the text that has just been swapped in.
      expect(press.defaultPrevented).toBe(true);
    });

    // On touch the letters grow to 16px as editing starts, so the browser's own caret would land in another word.
    it('a press on a whole name keeps its letter too, and one while editing is left to the browser', async () => {
      mountLong({ name: 'short name' });
      Object.assign(document, {
        caretRangeFromPoint: () => {
          const range = document.createRange();
          range.setStart(nameEl().firstChild!, 6);
          return range;
        },
      });
      const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      await act(async () => { nameEl().dispatchEvent(press); });
      expect(press.defaultPrevented).toBe(true);
      expect(window.getSelection()?.anchorOffset).toBe(6);
      const second = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      await act(async () => { nameEl().dispatchEvent(second); });
      expect(second.defaultPrevented).toBe(false);
    });

    it('Enter commits the full name, never the cut one, and Escape goes back to the cut', async () => {
      const onRename = vi.fn();
      mountLong({ onRename });
      await begin();
      await key('Enter');
      expect(onRename).toHaveBeenCalledWith(LONG);
      await begin();
      await type('other');
      await key('Escape');
      expect(nameEl().textContent).toBe(CUT);
    });
  });

  // Playwright selects all right after the click: the full name and the
  // selection must be in place by the next event, not in a passive effect.
  it('has the full name selected before passive effects run', async () => {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<OutputName name={LONG} label="x" onRename={() => {}} />, container));
    nameEl().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await Promise.resolve();
    await Promise.resolve();
    expect(nameEl().childNodes.length).toBe(1);
    expect(nameEl().firstChild?.textContent).toBe(LONG);
    expect(window.getSelection()?.toString()).toBe(LONG);
  });
});
