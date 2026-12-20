import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SlowOpen } from '#lib/pdf/slowOpen.ts';
import SlowOpenCard from './SlowOpenCard.tsx';
import { ToolShellContext } from './ToolShell.tsx';
import { englishShellMessages, hebrewShellMessages } from './shellMessages.ts';

describe('SlowOpenCard (PDK-144)', () => {
  let host: HTMLElement | undefined;
  afterEach(() => { act(() => render(null, host!)); host!.remove(); });
  const onReload = vi.fn();
  const requestReplace = vi.fn();
  const show = (why: SlowOpen | null, messages = englishShellMessages) => {
    host ??= document.createElement('div');
    document.body.appendChild(host);
    act(() => render(
      <ToolShellContext.Provider value={{ requestReplace, requestClear: vi.fn(), messages } as never}>
        <SlowOpenCard why={why} onReload={onReload} />
      </ToolShellContext.Provider>, host!));
    return host;
  };
  const buttons = (el: HTMLElement) => Array.from(el.querySelectorAll('button'), (b) => b.title);

  it('a reader that is not ready offers Reload first, with Replace beside it', () => {
    const el = show('reader');
    expect(el.textContent).toContain(englishShellMessages.slowOpenReader);
    expect(buttons(el)).toEqual([englishShellMessages.reloadTitle, englishShellMessages.replaceTitle]);
    act(() => el.querySelectorAll('button')[0].click());
    expect(onReload).toHaveBeenCalledOnce();
    expect(requestReplace).not.toHaveBeenCalled();
    act(() => el.querySelectorAll('button')[1].click());
    expect(requestReplace).toHaveBeenCalledOnce();
  });

  it.each([['file', 'slowOpenFile'], ['large-file', 'slowOpenLargeFile']] as const)('a %s still being read offers no Reload: it would start over', (why, key) => {
    const el = show(why);
    expect(el.textContent).toContain(englishShellMessages[key]);
    expect(buttons(el)).toEqual([englishShellMessages.replaceTitle]);
  });

  it('a file that could not be kept says to pick it again, and still offers Reload', () => {
    const el = show('not-kept');
    expect(el.textContent).toContain(englishShellMessages.slowOpenNotKept);
    expect(buttons(el)[0]).toBe(englishShellMessages.reloadTitle);
  });

  it('speaks the page language, and is announced from a region that is there before it', () => {
    const region = show(null, hebrewShellMessages).querySelector('[role="status"]')!;
    expect(region.textContent).toBe('');
    show('reader', hebrewShellMessages);
    expect(region.textContent).toContain(hebrewShellMessages.slowOpenReader);
    expect(host!.querySelector('[role="alert"]')).toBeNull();
  });
});
