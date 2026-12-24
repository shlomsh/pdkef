// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { handleFillTextKey } from './fillTextKeys.ts';
import { focusPreviousStop } from './fillDom.ts';
import { TICK_BOX_ATTR } from './fillTypes.ts';

/** A tick box, then a filled text whose options bar comes before its input, as DraggableWrapper draws it. */
function form(boxBefore: boolean) {
  document.body.innerHTML = `
    ${boxBefore ? `<span tabindex="0" ${TICK_BOX_ATTR}="box:1"></span>` : ''}
    <div data-editor-element>
      <div data-editor-actions><button>Bold</button><button>Delete</button></div>
      <textarea data-fill-input data-fill-key="el:1"></textarea>
    </div>`;
  const input = document.querySelector('textarea')!;
  let entered = 0;
  input.addEventListener('keydown', (event) => handleFillTextKey(
    { fillKey: 'el:1', enterKeyHint: 'next', onEnter: () => { entered += 1; }, onBack: () => focusPreviousStop('el:1') },
    event as KeyboardEvent & { currentTarget: Element },
  ));
  input.focus();
  /** True when the browser is left to do its own thing with the key. */
  const press = (key: string, modifiers: KeyboardEventInit = {}) =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...modifiers }));
  return { press, enteredTimes: () => entered };
}

describe('handleFillTextKey (PDK-122)', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('Shift+Tab goes to the stop before, past the text\'s own options bar', () => {
    expect(form(true).press('Tab', { shiftKey: true })).toBe(false);
    expect(document.activeElement?.getAttribute(TICK_BOX_ATTR)).toBe('box:1');
  });

  it('leaves Tab, and Shift+Tab on the first stop, to the browser', () => {
    const { press } = form(false);
    expect(press('Tab')).toBe(true);
    expect(press('Tab', { shiftKey: true })).toBe(true);
  });

  it('Alt+F10 goes into the options bar', () => {
    expect(form(true).press('F10', { altKey: true })).toBe(false);
    expect(document.activeElement?.textContent).toBe('Bold');
  });

  it('Enter moves on, but not with Shift or while composing', () => {
    const { press, enteredTimes } = form(true);
    press('Enter', { shiftKey: true });
    press('Enter', { isComposing: true });
    expect(enteredTimes()).toBe(0);
    expect(press('Enter')).toBe(false);
    expect(enteredTimes()).toBe(1);
  });
});
