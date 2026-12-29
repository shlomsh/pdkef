import type { RedactBoxElement } from '../lib/redactElements.ts';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setScreen } from '../../../test/support/screen.ts';
import RedactBox from './RedactBox.tsx';

const EL: RedactBoxElement = { id: 'a', type: 'blackout', left: 10, top: 10, width: 30, height: 10, pageIndex: 0 };

describe('RedactBox touch behaviour', () => {
  let container = document.createElement('div');
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
  });

  function mount(isSelected: boolean, onChange = vi.fn(), onSelect = vi.fn(), pseudoHost?: HTMLElement, drawing = false) {
    (pseudoHost ?? document.body).appendChild(container);
    const wrapper = document.createElement('div');
    wrapper.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 700, right: 500, bottom: 700, x: 0, y: 0, toJSON() {} }) as DOMRect;
    document.body.appendChild(wrapper);
    act(() => render(
      <RedactBox
        el={EL}
        isSelected={isSelected}
        drawing={drawing}
        pointer={{ onSelect, onChange, getPageWrapper: () => wrapper, onHoverEnter: () => {}, onHoverLeave: () => {} }}
        actions={{ onDelete: () => {}, onDuplicate: () => {}, onChangeStrength: () => {} }}
        color={{ onPick: () => {}, onMatchPage: () => {}, eyedropping: false, onToggleEyedropper: () => {} }}
      />,
      container,
    ));
    return { box: container.querySelector('.redact-box, [class*="redact-box"]') as HTMLElement, onChange, onSelect };
  }

  const touch = (type: string, x: number, y: number) =>
    new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [{ identifier: 1, target: document.body, clientX: x, clientY: y } as any] });

  it('a touch on an unselected box does not start a move or select', () => {
    const { box, onChange } = mount(false);
    act(() => { box.dispatchEvent(touch('touchstart', 100, 100)); });
    act(() => { document.dispatchEvent(touch('touchmove', 140, 160)); });
    act(() => { document.dispatchEvent(touch('touchend', 140, 160)); });
    expect(onChange).not.toHaveBeenCalled();
  });

  const mouse = (type: string, x: number, y: number) => new MouseEvent(type, { clientX: x, clientY: y, bubbles: true });
  it.each([
    ['mouse', false, true], ['mouse', true, false],
    ['touch', false, true], ['touch', true, false],
  ])('%s, with a tool that draws picked: %s, a drag on it moves it: %s', (kind, drawing, moves) => {
    const { box, onChange } = mount(true, undefined, undefined, undefined, drawing);
    const [make, down, move, up] = kind === 'mouse' ? [mouse, 'mousedown', 'mousemove', 'mouseup'] as const : [touch, 'touchstart', 'touchmove', 'touchend'] as const;
    act(() => { box.dispatchEvent(make(down, 100, 100)); });
    act(() => { window.dispatchEvent(make(move, 150, 300)); });
    act(() => { window.dispatchEvent(make(up, 150, 300)); });
    expect(onChange.mock.calls.length > 0).toBe(moves);
  });

  it('only a selected box takes over one-finger panning', () => {
    const unselected = mount(false).box.style.touchAction;
    act(() => render(null, container));
    const selected = mount(true).box.style.touchAction;
    expect(unselected).toContain('pan-y');
    expect(selected).not.toContain('pan');
  });

  it('on a coarse pointer the selected box controls render in a bar in document.body', () => {
    setScreen({ pointer: 'coarse', hover: 'none' });
    const { box } = mount(true);
    const bar = document.body.querySelector('[data-redact-box-bar]');
    expect(bar).not.toBeNull();
    expect(box.contains(bar)).toBe(false);
    expect(bar!.parentElement).toBe(document.body);
  });

  it('in pseudo full screen the bar portals into the element carrying data-pseudo-fullscreen', () => {
    setScreen({ pointer: 'coarse', hover: 'none' });
    const host = document.createElement('div');
    host.setAttribute('data-pseudo-fullscreen', '');
    document.body.appendChild(host);
    mount(true, vi.fn(), vi.fn(), host);
    const bar = document.querySelector('[data-redact-box-bar]');
    expect(bar!.parentElement).toBe(host);
    act(() => render(null, container));
    host.remove();
  });

  it('pressing the toolbar Delete button starts no drag and selects nothing', () => {
    const { box, onChange, onSelect } = mount(true);
    const del = box.querySelector<HTMLButtonElement>('[data-editor-actions] button[title="Delete"]')!;
    act(() => { del.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, clientY: 100, bubbles: true })); });
    act(() => { window.dispatchEvent(new MouseEvent('mousemove', { clientX: 150, clientY: 300, bubbles: true })); });
    act(() => { window.dispatchEvent(new MouseEvent('mouseup')); });
    expect(onSelect).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ['whiteout', { id: 'w', type: 'whiteout', left: 10, top: 10, width: 30, height: 10, pageIndex: 0, color: '#ffffff' }, 6],
    ['blackout', { id: 'w', type: 'blackout', left: 10, top: 10, width: 30, height: 10, pageIndex: 0 }, 3],
    ['blur', { id: 'w', type: 'blur', left: 10, top: 10, width: 30, height: 10, pageIndex: 0, strength: 0.3 }, 3],
  ] as [string, RedactBoxElement, number][])('a %s shows its toolbar and eight resizers only once selected', (type, whiteout, buttonCount) => {
    const wrapper = document.createElement('div');
    const renderBox = (isSelected: boolean) => act(() => render(
      <RedactBox
        el={whiteout}
        isSelected={isSelected}
        pointer={{ onSelect: () => {}, onChange: () => {}, getPageWrapper: () => wrapper, onHoverEnter: () => {}, onHoverLeave: () => {} }}
        actions={{ onDelete: () => {}, onDuplicate: () => {}, onChangeStrength: () => {} }}
        color={{ onPick: () => {}, onMatchPage: () => {}, eyedropping: false, onToggleEyedropper: () => {} }}
        repeatGroup={{ onRepeatOnEveryPage: () => {} }}
      />,
      container,
    ));
    document.body.appendChild(container);

    renderBox(false);
    const box = container.querySelector<HTMLElement>('[data-redact-box-id="w"]')!;
    expect(box.querySelector('[data-editor-actions]')).toBeNull();

    renderBox(true);
    expect(box.hasAttribute('data-editor-shape')).toBe(true);
    expect(box.querySelectorAll('[data-editor-resizer]')).toHaveLength(8);
    expect(box.querySelector('[data-editor-actions] button[title="Delete"]')).not.toBeNull();
    expect(box.querySelectorAll('[data-editor-actions] button')).toHaveLength(buttonCount);
    expect(box.querySelector('[data-editor-actions] [data-editor-blur-strength-input]') !== null).toBe(type === 'blur');
  });

  describe('press and hold to peek', () => {
    afterEach(() => { vi.useRealTimers(); });

    it('holding the box for 250ms peeks it, release covers it again, and it never moves', () => {
      const { box, onChange } = mount(true);
      vi.useFakeTimers();
      act(() => { box.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, clientY: 100, bubbles: true })); });
      act(() => { vi.advanceTimersByTime(250); });
      expect(box.hasAttribute('data-peeking')).toBe(true);
      document.body.dispatchEvent(new MouseEvent('mousemove', { clientX: 160, clientY: 180, bubbles: true }));
      expect(box.style.transform).not.toContain('translate(');
      expect(onChange).not.toHaveBeenCalled();
      act(() => { document.dispatchEvent(new MouseEvent('mouseup')); window.dispatchEvent(new MouseEvent('mouseup')); });
      expect(box.hasAttribute('data-peeking')).toBe(false);
    });

    // Chrome gives an unselected box a finger that rests just beside it, where the next box is about to be drawn.
    it('a finger resting beside an unselected box does not peek it, one on it does', () => {
      const { box } = mount(false);
      box.getBoundingClientRect = () => new DOMRect(50, 50, 100, 10);
      vi.useFakeTimers();
      const peeksAt = (y: number) => {
        act(() => { box.dispatchEvent(touch('touchstart', 60, y)); });
        act(() => { vi.advanceTimersByTime(300); });
        const peeking = box.hasAttribute('data-peeking');
        act(() => { document.dispatchEvent(touch('touchend', 60, y)); });
        return peeking;
      };
      expect(peeksAt(63)).toBe(false);
      expect(peeksAt(55)).toBe(true);
    });

    it('moving 8px before 250ms is a normal move, not a peek', () => {
      const { box } = mount(true);
      vi.useFakeTimers();
      act(() => { box.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, clientY: 100, bubbles: true })); });
      act(() => { document.body.dispatchEvent(new MouseEvent('mousemove', { clientX: 108, clientY: 100, bubbles: true })); });
      expect(box.style.transform).toContain('translate(');
      act(() => { vi.advanceTimersByTime(400); });
      expect(box.hasAttribute('data-peeking')).toBe(false);
      act(() => { window.dispatchEvent(new MouseEvent('mouseup')); });
    });
  });

  it('on a fine pointer the toolbar floats inside the box', () => {
    const { box } = mount(true);
    expect(document.body.querySelector('[data-redact-box-bar]')).toBeNull();
    expect(box.querySelector('[data-editor-actions]')).not.toBeNull();
  });
});

describe('RedactBox floating toolbar gap (RED-53)', () => {
  it('the pill sits 16px above the box, so the top handles can be grabbed', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const wrapper = document.createElement('div');
    act(() => render(
      <RedactBox el={EL} isSelected={true} pointer={{ onSelect: () => {}, onChange: () => {}, getPageWrapper: () => wrapper, onHoverEnter: () => {}, onHoverLeave: () => {} }}
        actions={{ onDelete: () => {}, onDuplicate: () => {}, onChangeStrength: () => {} }}
        color={{ onPick: () => {}, onMatchPage: () => {}, eyedropping: false, onToggleEyedropper: () => {} }} />,
      container,
    ));
    const pill = container.querySelector('[data-editor-actions]') as HTMLElement;
    expect(pill.style.transform).toContain('16px');
    act(() => render(null, container));
    container.remove();
  });
});

describe('RedactBox keyboard (RED-43)', () => {
  it('is focusable, named, and routes keys to the existing callbacks', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const onChange = vi.fn(), onSelect = vi.fn(), onDelete = vi.fn();
    const wrapper = document.createElement('div');
    act(() => render(
      <RedactBox el={EL} isSelected={true} pointer={{ onSelect: onSelect, onChange: onChange, getPageWrapper: () => wrapper, onHoverEnter: () => {}, onHoverLeave: () => {} }}
        actions={{ onDelete: onDelete, onDuplicate: () => {}, onChangeStrength: () => {} }}
        color={{ onPick: () => {}, onMatchPage: () => {}, eyedropping: false, onToggleEyedropper: () => {} }}
        pageSize={{ width: 500, height: 1000 }} />,
      container,
    ));
    const box = container.querySelector('[data-redact-box-id="a"]') as HTMLElement;
    expect(box.tabIndex).toBe(0);
    expect(box.getAttribute('aria-label')).toBe('Blackout box');
    const key = (k: string, init: any = {}) => act(() => { box.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })); });
    key('ArrowRight', { shiftKey: true });
    expect(onChange).toHaveBeenCalledWith('a', { left: 12, top: 10 });
    key('Delete');
    expect(onDelete).toHaveBeenCalledWith('a');
    key('Enter');
    expect(onSelect).toHaveBeenCalledWith('a');
    act(() => render(null, container));
    container.remove();
  });
});
