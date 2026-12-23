import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveAsk } from '../hooks/useSaveAsk.ts';
import SaveNote from './SaveNote.tsx';
import { setScreen } from '../../../test/support/screen.ts';

describe('SaveNote', () => {
  let container: HTMLElement;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
  });

  const makeAsk = (over: Partial<SaveAsk> = {}): SaveAsk => ({
    text: 'Still in 2 places', at: 'toolbar', help: { label: 'Show me', press: vi.fn() },
    anyway: { label: 'Download anyway', press: vi.fn() }, close: vi.fn(), ...over,
  });
  const mount = (ask: SaveAsk) => act(() => render(<SaveNote ask={ask} />, container));
  const part = (name: 'help' | 'anyway' | 'close') => document.querySelector<HTMLButtonElement>(`[data-redact-save-ask] [data-redact-ask="${name}"]`);

  it('says the question and offers both ways', () => {
    mount(makeAsk());
    expect(container.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Still in 2 places');
    expect(container.textContent).toContain('Still in 2 places');
    expect(part('help')!.textContent).toBe('Show me');
    expect(part('anyway')!.textContent).toBe('Download anyway');
  });

  it('has no first button when there is no help', () => {
    mount(makeAsk({ help: null }));
    expect(part('help')).toBeNull();
    expect(part('anyway')).not.toBeNull();
  });

  it('calls the press of each button', () => {
    const ask = makeAsk();
    mount(ask);
    act(() => part('help')!.click());
    expect(ask.help!.press).toHaveBeenCalledOnce();
    expect(ask.anyway.press).not.toHaveBeenCalled();
    act(() => part('anyway')!.click());
    expect(ask.anyway.press).toHaveBeenCalledOnce();
    expect(ask.close).not.toHaveBeenCalled();
  });

  it.each(['anyway', 'close'] as const)('gives focus back to where it was before the note came, on %s', (name) => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const ask = makeAsk();
    mount(ask);
    part(name)!.focus();
    act(() => part(name)!.click());
    expect(name === 'close' ? ask.close : ask.anyway.press).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('gives focus to the Drive arrow when the menu item it came from is gone', () => {
    const arrow = document.body.appendChild(document.createElement('button'));
    arrow.setAttribute('data-drive-arrow', '');
    const item = document.body.appendChild(document.createElement('button'));
    item.focus();
    mount(makeAsk());
    item.remove();
    act(() => part('close')!.click());
    expect(document.activeElement).toBe(arrow);
    arrow.remove();
  });

  it('stays in place with a mouse, and goes to the overlay host on touch', () => {
    mount(makeAsk());
    expect(container.querySelector('[data-redact-save-ask]')).not.toBeNull();
    act(() => render(null, container));
    setScreen({ pointer: 'coarse', hover: 'none' });
    mount(makeAsk());
    expect(container.querySelector('[data-redact-save-ask]')).toBeNull();
    expect(document.querySelector('[data-redact-save-ask]')!.parentElement).toBe(document.body);
  });
});
