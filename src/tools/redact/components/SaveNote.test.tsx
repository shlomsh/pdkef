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

  it('has no way on when the file is already saved', () => {
    mount(makeAsk({ anyway: null }));
    expect(part('help')).not.toBeNull();
    expect(part('anyway')).toBeNull();
    expect(part('close')).not.toBeNull();
  });

  it('calls the press of each button', () => {
    const ask = makeAsk();
    mount(ask);
    act(() => part('help')!.click());
    expect(ask.help!.press).toHaveBeenCalledOnce();
    expect(ask.anyway!.press).not.toHaveBeenCalled();
    act(() => part('anyway')!.click());
    expect(ask.anyway!.press).toHaveBeenCalledOnce();
    expect(ask.close).not.toHaveBeenCalled();
  });

  it.each(['anyway', 'close'] as const)('gives focus back to where it was before the note came, on %s', (name) => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const ask = makeAsk();
    mount(ask);
    part(name)!.focus();
    act(() => part(name)!.click());
    expect(name === 'close' ? ask.close : ask.anyway!.press).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it.each(['toolbar', 'page'] as const)('gives focus to the Download it hangs under when the button it came from is gone: %s', (at) => {
    const download = (where: string) => {
      const button = document.body.appendChild(document.createElement('button'));
      button.setAttribute('data-export-download', where);
      return button;
    };
    const buttons = { toolbar: download('toolbar'), page: download('page') };
    // A menu item takes the focus with it when its menu closes, which is before the note comes.
    expect(document.activeElement).toBe(document.body);
    mount(makeAsk({ at }));
    act(() => part('close')!.click());
    expect(document.activeElement).toBe(buttons[at]);
    buttons.toolbar.remove();
    buttons.page.remove();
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
