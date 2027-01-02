import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MergeRailNote from './MergeRailNote.tsx';
import { englishMergeMessages as t } from '../messages.ts';
import type { BeforeInstallPromptEvent } from '../state/mergeState.ts';

describe('MergeRailNote', () => {
  let container: HTMLElement;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
  });

  const mount = (props: Partial<Parameters<typeof MergeRailNote>[0]> = {}) => {
    act(() => render(
      <MergeRailNote handoffFailed={false} showInstallLine={false} installPrompt={null} onIos={false} onInstall={() => {}} t={t} {...props} />,
      container,
    ));
  };
  const line = () => container.querySelector('[data-install-line]');

  it('is empty when there is nothing to say', () => {
    mount();
    expect(container.childElementCount).toBe(0);
  });

  it('says a hand-off failed', () => {
    mount({ handoffFailed: true });
    expect(container.querySelector('[role="status"]')?.textContent).toBe(t.handoffFailed);
    expect(line()).toBeNull();
  });

  it('shows the install line with the wording for other browsers, and for iOS', () => {
    mount({ showInstallLine: true });
    expect(line()?.textContent).toContain('works even without a connection');
    expect(line()?.textContent).toContain(t.installOther);
    mount({ showInstallLine: true, onIos: true });
    expect(line()?.textContent).toContain(t.installIos);
  });

  it('offers the browser install prompt as a link in the install line', () => {
    const onInstall = vi.fn();
    const installPrompt: BeforeInstallPromptEvent = Object.assign(new Event('beforeinstallprompt'), { prompt: () => Promise.resolve() });
    mount({ showInstallLine: true, installPrompt, onInstall });
    const install = container.querySelector('[data-install-line] button') as HTMLButtonElement;
    expect(install.textContent).toBe('install');
    act(() => install.click());
    expect(onInstall).toHaveBeenCalledTimes(1);
  });
});
