import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { setScreen } from '../../../test/support/screen.ts';
import Popover from '#shell/Popover.tsx';
import FontPickerMenu, { FONT_PREVIEW_DELAY_MS } from './FontPickerMenu.tsx';
import { resolveFontFamily, HANDWRITING_FONTS, TEXT_FONTS } from '#editor/text/fonts.js';

// The real Popover runs; the spy only records the props the menu hands it.
vi.mock('#shell/Popover.tsx', { spy: true });

// SNG-17: the screen's pointer, which useCoarsePointer reads on mount.
function setPointer(coarse: boolean) {
  setScreen(coarse ? { pointer: 'coarse', hover: 'none', width: 390, height: 664 } : { pointer: 'fine', hover: 'hover' });
}

describe('FontPickerMenu', () => {
  let container: HTMLDivElement | null;

  // The test screen is a desktop with a fine pointer; the "on a phone" describe
  // below sets a coarse one per test.

  afterEach(() => {
    vi.useRealTimers();
    if (container) {
      act(() => render(null, container as any));
      container.remove();
      container = null;
    }
    document.body.innerHTML = '';
  });

  function openMenu(value: string, text: string, extra = {}) {
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => {
      render(
        <FontPickerMenu value={value} text={text} onChange={() => {}} {...extra} />,
        container as any,
      );
    });
    act(() => {
      container!.querySelector('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    return document.body.querySelector('[data-font-picker-menu]') as HTMLElement;
  }

  const options = (menu: HTMLElement) => [...menu.querySelectorAll('[role="option"]')] as HTMLButtonElement[];
  const option = (menu: HTMLElement, family: string) => menu.querySelector(`[data-font-name="${family}"]`) as HTMLButtonElement;

  it('checks the effective font rather than the requested font', () => {
    const text = 'שלום עולם';
    const effective = resolveFontFamily('Caveat', text);
    expect(effective).toBe('Gveret Levin');

    const menu = openMenu(effective, text);
    expect(option(menu, 'Caveat').getAttribute('aria-selected')).toBe('false');
    expect(option(menu, 'Gveret Levin').getAttribute('aria-selected')).toBe('true');
  });

  it('leaves supported rows uncluttered and gives incomplete rows a compact fallback label', () => {
    const text = 'שלום עולם';
    const menu = openMenu(resolveFontFamily('Caveat', text), text);
    const caveat = option(menu, 'Caveat');
    const gveret = option(menu, 'Gveret Levin');

    expect(caveat.textContent).toBe('CaveatFallback: Gveret Levin');
    expect(caveat.className).toMatch(/unsupported/);
    expect(gveret.textContent).toBe('Gveret Levin');
    expect(gveret.className).not.toMatch(/unsupported/);
    expect(menu.textContent).not.toContain('Includes all your text');
    expect(menu.textContent).not.toContain('Fonts marked');
  });

  it('does not repeat the element text in an incomplete row', () => {
    const text = 'שלום עולם '.repeat(6);
    const menu = openMenu('Caveat', text);
    const caveat = option(menu, 'Caveat');

    expect(caveat.textContent).toBe('CaveatFallback: Gveret Levin');
  });

  it('uses canonical family names in one alphabetical list', () => {
    const menu = openMenu('Arimo', 'Hello');
    const names = options(menu).map((item) => item.dataset.fontName!);
    const catalogue = [...new Set([...TEXT_FONTS, ...HANDWRITING_FONTS])];
    const sorted = [...catalogue].sort(new Intl.Collator('en', { sensitivity: 'base' }).compare);

    expect(names).toEqual(sorted);
    expect(names).toHaveLength(catalogue.length);
    expect(options(menu).map((item) => item.childNodes[0].textContent)).toEqual(names);
    expect(menu.textContent).not.toContain('Hebrew (');
    expect(menu.textContent).not.toContain('Arabic (');
    expect(menu.textContent).not.toContain('Helvetica');
  });

  it('filters case-insensitively by font family name and shows an empty result', () => {
    const menu = openMenu('Arimo', 'Hello');
    const search = menu.querySelector('input[type="search"]') as HTMLInputElement;
    expect(document.activeElement).toBe(search);

    act(() => {
      search.value = 'noto sans j';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(options(menu).map((item) => item.dataset.fontName)).toEqual(['Noto Sans JP']);

    act(() => {
      search.value = 'no such face';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(options(menu)).toEqual([]);
    expect(menu.textContent).toContain('No fonts found.');
  });

  it('previews after a short hover delay without committing', () => {
    vi.useFakeTimers();
    const onPreview = vi.fn();
    const onChange = vi.fn();
    const menu = openMenu('Arimo', 'Hello', { onPreview, onChange });
    const caveat = option(menu, 'Caveat');

    act(() => { caveat.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); });
    act(() => { vi.advanceTimersByTime(FONT_PREVIEW_DELAY_MS - 1); });
    expect(onPreview).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();

    act(() => { vi.advanceTimersByTime(1); });
    expect(onPreview).toHaveBeenCalledWith('Caveat');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('cancels a pending preview when the pointer moves to another font', () => {
    vi.useFakeTimers();
    const onPreview = vi.fn();
    const menu = openMenu('Arimo', 'Hello', { onPreview });

    act(() => { option(menu, 'Caveat').dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); });
    act(() => { vi.advanceTimersByTime(FONT_PREVIEW_DELAY_MS / 2); });
    act(() => { option(menu, 'Tinos').dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); });
    act(() => { vi.advanceTimersByTime(FONT_PREVIEW_DELAY_MS); });

    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onPreview).toHaveBeenCalledWith('Tinos');
  });

  it('does not preview a row that the pointer leaves before the delay', () => {
    vi.useFakeTimers();
    const onPreview = vi.fn();
    const menu = openMenu('Arimo', 'Hello', { onPreview });
    const caveat = option(menu, 'Caveat');

    act(() => { caveat.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true })); });
    act(() => { caveat.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true })); });
    act(() => { vi.advanceTimersByTime(FONT_PREVIEW_DELAY_MS); });

    expect(onPreview).not.toHaveBeenCalled();
  });

  it('restores the committed preview when the pointer leaves the picker', () => {
    const onPreviewEnd = vi.fn();
    const menu = openMenu('Arimo', 'Hello', { onPreviewEnd });

    act(() => { menu.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true })); });
    expect(onPreviewEnd).toHaveBeenCalledOnce();
  });

  it('click commits the font, clears the preview, and closes the picker', () => {
    const onChange = vi.fn();
    const onPreviewEnd = vi.fn();
    const menu = openMenu('Arimo', 'Hello', { onChange, onPreviewEnd });

    act(() => option(menu, 'Caveat').click());
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenCalledWith('Caveat');
    expect(onPreviewEnd).toHaveBeenCalledOnce();
    expect(document.body.querySelector('[data-font-picker-menu]')).toBeNull();
  });

  it('keeps incomplete rows selectable and explains their actual fallback', () => {
    const onChange = vi.fn();
    const menu = openMenu('Arimo', 'Hello مرحبا', { onChange });
    const arimo = option(menu, 'Arimo');

    expect(arimo.disabled).toBe(false);
    expect(arimo.getAttribute('aria-disabled')).not.toBe('true');
    expect(arimo.textContent).toBe('ArimoFallback: Vazirmatn');
    act(() => arimo.click());
    expect(onChange).toHaveBeenCalledWith('Arimo');
  });

  it('annotates every row when no single font includes a mixed-script string', () => {
    const menu = openMenu('Assistant', 'שלום Hello مرحبا');
    const items = options(menu);
    expect(items.every((item) => item.dataset.fontSupport === 'incompatible')).toBe(true);
    expect(items.every((item) => item.textContent?.includes('Doesn’t support this text'))).toBe(true);
    expect(option(menu, 'Assistant').textContent).not.toContain('مرحبا');
    expect(option(menu, 'Scheherazade New').textContent).not.toContain('שלום');
  });

  it('opens beside the element, anchored to [data-editor-element], with side fallbacks before below/above', () => {
    const menu = openMenu('Arimo', 'Hello');
    expect(menu).not.toBeNull();

    const call = (Popover as unknown as { mock: { calls: any[][] } }).mock.calls.at(-1)!;
    const props = call[0];
    expect(props.anchorClosest).toBe('[data-editor-element]');
    expect(props.placement).toBe('right-start');
    expect(props.placement).not.toBe('bottom-end');
    expect(props.crossAxisOffset).toBeUndefined();
    expect(props.stablePosition).toBeUndefined();

    const middlewareNames = props.middleware.map((entry: { name: string }) => entry.name);
    expect(middlewareNames).toEqual(['offset', 'flip', 'shift']);
    const flipEntry = props.middleware.find((entry: { name: string }) => entry.name === 'flip');
    expect(flipEntry.options[0].fallbackPlacements).toEqual(['left-start', 'bottom-start', 'top-start']);
    expect(flipEntry.options[0].crossAxis).toBe(false);
    const shiftEntry = props.middleware.find((entry: { name: string }) => entry.name === 'shift');
    expect(shiftEntry.options[0]).toEqual({ crossAxis: true, mainAxis: false, padding: 5 });
  });

  it('shows the effective canonical family in the trigger title', () => {
    const text = 'שלום עולם';
    const effective = resolveFontFamily('Caveat', text);
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<FontPickerMenu value={effective} text={text} onChange={() => {}} />, container as any));
    expect(container.querySelector('button')!.title).toBe('Font: Gveret Levin');
  });

  describe('on a phone (coarse pointer)', () => {
    beforeEach(() => {
      setPointer(true);
      // jsdom has no real <dialog> behaviour; see FontSheet.test.tsx.
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no dialog showModal or close, so no real one to run
      HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no dialog showModal or close, so no real one to run
      HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false; });
    });

    it('opens the sheet, not the popover', () => {
      const menu = openMenu('Arimo', 'Hello');
      expect(menu).toBeNull();
      expect(document.body.querySelector('[data-font-picker-sheet]')).not.toBeNull();
    });
  });

  describe('on an iPad (coarse pointer, wide screen)', () => {
    beforeEach(() => setScreen({ pointer: 'coarse', hover: 'none', width: 744, height: 1133 }));

    it('opens the list beside the text, not the phone sheet', () => {
      expect(openMenu('Arimo', 'Hello')).not.toBeNull();
      expect(document.body.querySelector('[data-font-picker-sheet]')).toBeNull();
    });

    describe('with the keyboard up', () => {
      const show = (height: number, cardBottom: number) => {
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no visualViewport, and no keyboard to shrink one.
        vi.stubGlobal('visualViewport', Object.assign(new EventTarget(), { scale: 1, offsetLeft: 0, offsetTop: 0, pageLeft: 0, pageTop: 0, width: 1133, height }));
        const card = document.createElement('div');
        card.dataset.toolShell = '';
        card.getBoundingClientRect = () => new DOMRect(0, 0, 1133, cardBottom);
        document.body.appendChild(card);
      };
      afterEach(() => { vi.unstubAllGlobals(); });

      it.each([
        ['the room between the tool card and the keyboard', 354, 130, '216px'],
        ['never less than a few fonts', 200, 130, '200px'],
      ])('gives the list %s', async (_name, height, cardBottom, room) => {
        show(height, cardBottom);
        const menu = openMenu('Arimo', 'Hello')!;
        await act(drainPromises);
        const popover = menu.closest<HTMLElement>('[data-editor-popover]')!;
        expect(popover.style.getPropertyValue('--font-menu-room')).toBe(room);
      });
    });

    it('leaves the search field alone, so opening the list never raises the keyboard', () => {
      const menu = openMenu('Arimo', 'Hello')!;
      expect(menu.contains(document.activeElement)).toBe(false);
    });
  });

  describe('on a mouse (fine pointer)', () => {
    beforeEach(() => setPointer(false));

    it('still renders the popover', () => {
      const menu = openMenu('Arimo', 'Hello');
      expect(menu).not.toBeNull();
      expect(document.body.querySelector('[data-font-picker-sheet]')).toBeNull();
    });
  });
});
