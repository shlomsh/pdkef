import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolShellContext } from '../ToolShell.tsx';
import { englishShellMessages } from '../shellMessages.ts';
import PageLoadStatus from './PageLoadStatus.tsx';

describe('PageLoadStatus', () => {
  let container: HTMLElement;
  beforeEach(() => { container = document.createElement('div'); });
  afterEach(() => { render(null, container); });

  it('offers Replace in the language of the page when a file did not open', () => {
    const requestReplace = vi.fn();
    const messages = { ...englishShellMessages, replaceLabel: 'החלפת קובץ', replaceTitle: 'החלפת הקובץ הנוכחי' };
    act(() => render(
      <ToolShellContext.Provider value={{ requestReplace, requestClear: vi.fn(), messages }}>
        <PageLoadStatus status="error" loadingText="Loading pages" failure={<p>This file did not open.</p>} />
      </ToolShellContext.Provider>,
      container,
    ));
    const button = container.querySelector('button');
    expect(container.textContent).toBe('This file did not open.החלפת קובץ');
    expect(button.title).toBe('החלפת הקובץ הנוכחי');
    act(() => button.click());
    expect(requestReplace).toHaveBeenCalledTimes(1);
  });
});
