import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DriveSaveMenu from './DriveSaveMenu.tsx';
import { englishShellMessages } from './shellMessages.ts';

const t = englishShellMessages.saveToDrive;
type Drive = Parameters<typeof DriveSaveMenu>[0]['drive'];

describe('DriveSaveMenu', () => {
  let container: HTMLElement;
  const save = vi.fn();
  const mount = (drive: Partial<Drive>) => act(() => render(<DriveSaveMenu drive={{ state: 'idle', link: null, available: true, save, ...drive }} />, container));
  const arrow = () => container.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
  const menu = () => document.body.querySelector('[role="menu"]');
  beforeEach(() => { container = document.createElement('div'); document.body.append(container); save.mockReset(); });
  afterEach(() => { render(null, container); container.remove(); });

  it('RED-73: the arrow carries data-drive-arrow for the strip finish', () => {
    mount({});
    expect(arrow()?.hasAttribute('data-drive-arrow')).toBe(true);
  });

  it('renders nothing when unavailable and idle', () => {
    mount({ available: false });
    expect(container.innerHTML).toBe('');
  });

  it('is a closed arrow that opens a menu with the Save item, calling save directly from the tap', () => {
    mount({});
    expect(arrow()?.getAttribute('aria-label')).toBe(t.more);
    expect(arrow()?.getAttribute('aria-expanded')).toBe('false');
    expect(menu()).toBeNull();
    act(() => arrow()?.click());
    expect(arrow()?.getAttribute('aria-expanded')).toBe('true');
    const item = document.body.querySelector<HTMLButtonElement>('[role="menuitem"]');
    expect(item?.textContent).toContain(t.save);
    const img = item?.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/images/brand/google-drive-2026.png');
    expect(img?.getAttribute('alt')).toBe('');
    act(() => item?.click());
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('opens itself when saving starts and shows the status without a button', () => {
    mount({});
    mount({ state: 'saving' });
    expect(menu()).not.toBeNull();
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe(t.saving);
    expect(document.body.querySelector('[role="menuitem"]')).toBeNull();
  });

  it('shows Saved with an Open link only when there is one', () => {
    mount({ state: 'saved', link: 'https://drive.google.com/file/d/1/view' });
    const a = document.body.querySelector<HTMLAnchorElement>('a');
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe(t.saved);
    const link = document.body.querySelector<HTMLAnchorElement>('[data-drive-saved] a');
    expect(link?.textContent).toBe(t.openShort);
    expect(link?.getAttribute('aria-label')).toBe(t.open);
    expect(link?.closest('[data-drive-saved]')?.querySelector('[role="status"]')?.textContent).toBe(t.saved);
    expect(a?.getAttribute('href')).toBe('https://drive.google.com/file/d/1/view');
    expect(a?.getAttribute('target')).toBe('_blank');
    expect(a?.getAttribute('rel')).toBe('noopener');
    mount({ state: 'saved', link: null });
    expect(document.body.querySelector('a')).toBeNull();
  });

  it('shows the failure with a retry item, and stays open until Escape', () => {
    mount({ state: 'failed' });
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe(t.failed);
    act(() => document.body.querySelector<HTMLButtonElement>('[role="menuitem"]')?.click());
    expect(save).toHaveBeenCalledTimes(1);
    act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    expect(menu()).toBeNull();
  });

  describe('with a tool\'s own choices', () => {
    const chosen = vi.fn();
    const mountChoices = (drive?: Partial<Drive>) => act(() => render(
      <DriveSaveMenu label="Print and more" drive={drive && { state: 'idle', link: null, available: true, save, ...drive }}>
        {(close) => <><button type="button" role="menuitem" onClick={() => { chosen(); close(); }}>One</button><button type="button" role="menuitem">Two</button></>}
      </DriveSaveMenu>, container));
    const names = () => [...document.body.querySelectorAll('[role="menuitem"]')].map((el) => el.textContent);
    const press = (key: string) => act(() => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
    beforeEach(() => chosen.mockReset());

    it('the arrow is there without Drive, under the label it is given', () => {
      mountChoices();
      expect(arrow()?.getAttribute('aria-label')).toBe('Print and more');
      act(() => arrow()?.click());
      expect(names()).toEqual(['One', 'Two']);
    });

    it('Drive comes last when it is connected, and not at all when it is not', () => {
      mountChoices({});
      act(() => arrow()?.click());
      expect(names()).toEqual(['One', 'Two', t.save]);
      mountChoices({ available: false });
      expect(names()).toEqual(['One', 'Two']);
    });

    it('a save in flight shows its status under the choices', () => {
      mountChoices({});
      mountChoices({ state: 'saving' });
      expect(names()).toEqual(['One', 'Two']);
      expect(document.body.querySelector('[role="status"]')?.textContent).toBe(t.saving);
    });

    it('the keys walk one choice at a time, and a choice, Escape and Tab close it and give the arrow its focus back', () => {
      mountChoices();
      act(() => arrow()?.click());
      expect(document.activeElement?.textContent).toBe('One');
      press('ArrowDown');
      expect(document.activeElement?.textContent).toBe('Two');
      press('ArrowDown');
      act(() => (document.activeElement as HTMLElement).click());
      expect(chosen).toHaveBeenCalledTimes(1);
      for (const key of ['', 'Escape', 'Tab']) {
        if (key) { act(() => arrow()?.click()); press(key); }
        expect(menu(), key).toBeNull();
        expect(document.activeElement, key).toBe(arrow());
      }
    });
  });
});
