import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setScreen } from '../test/support/screen.ts';
import ArmHint from './ArmHint.tsx';
import { TOUCH_HINT_MS, useAutoArmHint } from './hooks/toolArming.js';

/* SIGN-31: the one-time lock hint on touch; with a mouse it is a tooltip. The
   test screen is a desktop by default; these tests set it to one device or the other. */
describe('ArmHint and useAutoArmHint', () => {
  let container: HTMLDivElement;

  const pretendDevice = (touch: boolean) => {
    setScreen(touch ? { pointer: 'coarse', hover: 'none' } : { pointer: 'fine', hover: 'hover' });
  };

  let noteArmed: (tool: string | null) => void = () => {};
  const Harness = () => {
    const hint = useAutoArmHint();
    noteArmed = hint.noteArmed;
    return (
      <ArmHint tool="text" label="Text" action="Click on a page to place a text box." locked={false} autoShowTool={hint.autoShowTool}>
        <button type="button">Text</button>
      </ArmHint>
    );
  };

  const mount = () => act(() => { render(<Harness />, container); });
  const bubble = () => document.body.querySelector('[role="tooltip"]');

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    act(() => { render(null, container); });
    container.remove();
    vi.useRealTimers();
  });

  it('on touch, shows only the double-tap line on the first arm, then fades', () => {
    pretendDevice(true);
    mount();
    expect(bubble()).toBeNull();
    act(() => { noteArmed('text'); });
    expect(bubble()?.textContent).toBe('Double-tap to keep Text on');
    act(() => { vi.advanceTimersByTime(TOUCH_HINT_MS); });
    expect(bubble()).toBeNull();
  });

  it('on touch, shows once per device, not once per visit', () => {
    pretendDevice(true);
    mount();
    act(() => { noteArmed('text'); });
    act(() => { vi.advanceTimersByTime(TOUCH_HINT_MS); });

    // A new visit: a fresh mount, the same device's storage.
    act(() => { render(null, container); });
    mount();
    act(() => { noteArmed('text'); });
    expect(bubble()).toBeNull();
  });

  it('on touch, is gone at the next press anywhere, which still reaches what was pressed (PDK-188)', () => {
    pretendDevice(true);
    mount();
    act(() => { noteArmed('text'); });
    const pressed = vi.fn();
    document.body.addEventListener('pointerdown', pressed);
    const press = new Event('pointerdown', { bubbles: true, cancelable: true });
    act(() => { document.body.dispatchEvent(press); });
    document.body.removeEventListener('pointerdown', pressed);
    expect(bubble()).toBeNull();
    expect(pressed).toHaveBeenCalledOnce();
    expect(press.defaultPrevented).toBe(false);
  });

  it('with a mouse, shows nothing by itself, and the whole tooltip on focus', () => {
    pretendDevice(false);
    mount();
    act(() => { noteArmed('text'); });
    expect(bubble()).toBeNull();
    act(() => { container.querySelector('button')!.focus(); });
    expect(bubble()?.textContent).toContain('Double-click to keep Text on');
    expect(bubble()?.textContent).toContain('Click on a page to place a text box.');
    expect(localStorage.getItem('pdf-toolkit:double-tap-hint-seen')).toBeNull();
  });
});
