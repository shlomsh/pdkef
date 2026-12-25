import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { setScreen } from '../../../test/support/screen.ts';
import usePhoneScreen from './usePhoneScreen.ts';

const TOUCH = { pointer: 'coarse', hover: 'none' } as const;
const MOUSE = { pointer: 'fine', hover: 'hover' } as const;

let host: HTMLDivElement | null = null;
let phone: boolean | null = null;
function Harness() {
  phone = usePhoneScreen();
  return null;
}
function mount() {
  host = document.createElement('div');
  act(() => render(<Harness />, host!));
}

describe('usePhoneScreen', () => {
  afterEach(() => {
    act(() => render(null, host!));
    host = null;
    phone = null;
  });

  it.each([
    ['an iPhone', { width: 390, height: 664, ...TOUCH }, true],
    ['a large iPhone held sideways', { width: 932, height: 430, ...TOUCH }, true],
    ['an iPad sharing its screen with another app', { width: 375, height: 1133, ...TOUCH }, true],
    ['an iPad mini', { width: 744, height: 1026, ...TOUCH }, false],
    ['an iPad mini held sideways', { width: 1133, height: 637, ...TOUCH }, false],
    ['a 13 inch iPad held sideways', { width: 1376, height: 960, ...TOUCH }, false],
    ['a narrow window on a computer', { width: 390, height: 664, ...MOUSE }, false],
  ])('%s: %o is %s', (_name, screen, expected) => {
    setScreen(screen);
    mount();
    expect(phone).toBe(expected);
  });

  it('follows the screen when an iPad app is made narrow', () => {
    setScreen({ width: 1133, height: 637, ...TOUCH });
    mount();
    expect(phone).toBe(false);
    act(() => setScreen({ width: 375 }));
    expect(phone).toBe(true);
  });
});
