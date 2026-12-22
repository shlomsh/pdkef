import { render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEyedropper } from './pageSampling.ts';

// Which presses and keys the picker takes. The colours and the loupe need real pixels: pageSampling.browser.test.tsx.
describe('eyedropper events', () => {
  const onDone = vi.fn();
  let host: HTMLElement;
  let page: HTMLElement;

  function Host() {
    const [active, setActive] = useState(true);
    useEyedropper(active, () => {}, () => { onDone(); setActive(false); }, '.redact-draw-area');
    return null;
  }

  beforeEach(() => {
    onDone.mockClear();
    page = document.createElement('div');
    page.className = 'redact-draw-area';
    page.appendChild(document.createElement('canvas'));
    document.body.appendChild(page);
    host = document.createElement('div');
    act(() => render(<Host />, host));
  });

  afterEach(() => {
    act(() => render(null, host));
    page.remove();
  });

  const press = (button: number) => {
    const down = new MouseEvent('mousedown', { button, bubbles: true, cancelable: true });
    page.querySelector('canvas')!.dispatchEvent(down);
    return down;
  };

  /** Runs `during`, and says how many events of this type reached the page. */
  async function reached(type: string, during: () => void | Promise<void>) {
    const onPage = vi.fn();
    document.body.addEventListener(type, onPage);
    await during();
    document.body.removeEventListener(type, onPage);
    return onPage.mock.calls.length;
  }

  const escape = () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); };
  const click = () => { document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); };

  it('an Escape while picking is the picker\'s', async () => {
    expect(await reached('keydown', escape)).toBe(0);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('once a press has picked, the very next Escape is the page\'s (PDK-212)', async () => {
    expect(await reached('keydown', async () => {
      press(0);
      // Only the render itself may pass, never a frame: a fast Escape comes before the next paint.
      await Promise.resolve();
      escape();
    })).toBe(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    click(); // the pick's own click, which it swallows
  });

  it('a right-button press neither picks nor arms a swallow', async () => {
    expect(press(2).defaultPrevented).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
    expect(await reached('click', click)).toBe(1);
  });
});
