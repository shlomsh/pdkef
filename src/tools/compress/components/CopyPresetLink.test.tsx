// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CopyPresetLink from './CopyPresetLink.tsx';
import { englishCompressMessages, hebrewCompressMessages } from '../messages';
import { drainPromises } from '../../../test/support/drainPromises.ts';

const t = englishCompressMessages;
let host: HTMLElement | null = null;

afterEach(() => {
  if (host) {
    act(() => render(null, host!));
    host.remove();
    host = null;
  }
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function mount(clipboard: unknown, messages = t) {
  history.replaceState(null, '', '/compress/');
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no clipboard, and what the browser does with a copy is the one thing this control reacts to.
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  host = document.createElement('div');
  document.body.appendChild(host);
  act(() => render(<CopyPresetLink t={messages} kb={200} />, host!));
}
const button = () => host!.querySelector('button') as HTMLButtonElement;

describe('CopyPresetLink', () => {
  it('keeps the number and its unit together, in that order, inside right-to-left text', () => {
    mount({ writeText: vi.fn() }, { ...t, ...hebrewCompressMessages });
    expect(button().textContent).toContain('\u2066200 KB\u2069');
  });

  it('names the size in its label', () => {
    mount({ writeText: vi.fn() });
    expect(button().textContent).toBe('Copy a link set to 200 KB');
  });

  it('copies this page with ?kb= and confirms', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the clipboard's answer (granted or refused) is the input under test; jsdom has no clipboard.
    const writeText = vi.fn().mockResolvedValue(undefined);
    mount({ writeText });
    await act(async () => { button().click(); await drainPromises(); });
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/compress/?kb=200`);
    expect(host!.querySelector('[role="status"]')!.textContent).toBe('Link copied. Whoever opens it gets 200 KB already set.');
  });

  it('keeps the button in place while it confirms, so focus stays on it', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the clipboard's answer (granted or refused) is the input under test; jsdom has no clipboard.
    mount({ writeText: vi.fn().mockResolvedValue(undefined) });
    const pressed = button();
    pressed.focus();
    await act(async () => { pressed.click(); await drainPromises(); });
    expect(pressed.isConnected).toBe(true);
    expect(document.activeElement).toBe(pressed);
    expect(pressed.textContent).toBe('Link copied. Whoever opens it gets 200 KB already set.');
  });

  it('goes back to the button after the confirmation', async () => {
    vi.useFakeTimers();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the clipboard's answer (granted or refused) is the input under test; jsdom has no clipboard.
    mount({ writeText: vi.fn().mockResolvedValue(undefined) });
    await act(async () => { button().click(); await Promise.resolve(); await Promise.resolve(); });
    expect(host!.querySelector('[role="status"]')!.textContent).not.toBe('');
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(host!.querySelector('[role="status"]')!.textContent).toBe('');
    expect(button().textContent).toBe('Copy a link set to 200 KB');
  });

  it('shows the link in a read-only field when copying is refused', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the clipboard's answer (granted or refused) is the input under test; jsdom has no clipboard.
    mount({ writeText: vi.fn().mockRejectedValue(new Error('denied')) });
    await act(async () => { button().click(); await drainPromises(); });
    const input = host!.querySelector('input') as HTMLInputElement;
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe(`${location.origin}/compress/?kb=200`);
    expect(host!.textContent).toContain('Copy this link:');
    expect(document.activeElement).toBe(input);
  });

  it('shows the field when there is no clipboard', async () => {
    mount(undefined);
    await act(async () => { button().click(); await drainPromises(); });
    expect(host!.querySelector('input')).not.toBeNull();
  });
});
