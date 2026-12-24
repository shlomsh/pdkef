import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DownloadElement from '../DownloadElement.tsx';
import type { DownloadMessages } from '../shellMessages.ts';
import QuietDownload from './QuietDownload.tsx';

type QuietDownloadProps = Parameters<typeof QuietDownload>[0];

const messages: DownloadMessages = {
  addOneMore: 'Add one more file to merge',
  allSkipped: 'Every page is skipped',
  downloadAgain: 'download again',
  downloadLabel: 'Download merged PDF',
  buildFailed: 'Fix the file above to merge',
  preparingPages: 'Preparing {count} pages…',
  renderProgress: '{done} of {total} rendered',
  savedLabel: 'Saved',
};

const READY = { state: 'ready', linkReady: true, href: 'blob:merged' } as const;

describe('QuietDownload', () => {
  let container: HTMLElement;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
  });

  const props = (over: Partial<QuietDownloadProps>): QuietDownloadProps => ({
    state: 'preparing', linkReady: false, href: null, fileName: 'merged.pdf', label: 'Download',
    onDownloadTap: vi.fn(), onPreparingTap: vi.fn(), onWarm: vi.fn(), ...over,
  });
  const quiet = () => container.querySelector('[data-quiet-download]') as HTMLElement;
  const mount = (over: Partial<QuietDownloadProps> = {}) => {
    act(() => render(<QuietDownload {...props(over)} />, container));
    return quiet();
  };
  const press = (el: HTMLElement, key: string) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    act(() => { el.dispatchEvent(event); });
    return event;
  };

  // PDK-240: the control was replaced when the output landed, so focus fell to the page and
  // the Download element at the end of the page took it.
  it('keeps keyboard focus when the output is ready, with the Download element on the same page', () => {
    const both = (over: Partial<QuietDownloadProps>) => {
      const p = props(over);
      act(() => render(
        <>
          <QuietDownload {...p} />
          <DownloadElement state={p.state} href={p.href} fileName={p.fileName} messages={messages} />
        </>,
        container,
      ));
    };
    both({});
    quiet().focus();
    expect(document.activeElement).toBe(quiet());
    both(READY);
    expect(quiet().getAttribute('href')).toBe('blob:merged');
    expect(document.activeElement).toBe(quiet());
  });

  it('keeps focus when an edit sends a ready output back to preparing', () => {
    const link = mount(READY);
    link.focus();
    mount();
    expect(quiet().hasAttribute('href')).toBe(false);
    expect(document.activeElement).toBe(quiet());
  });

  it('is a button before the output is ready, pressed by Enter and Space', () => {
    const onPreparingTap = vi.fn();
    const button = mount({ onPreparingTap });
    expect(button.getAttribute('role')).toBe('button');
    expect(button.tabIndex).toBe(0);
    expect(button.hasAttribute('download')).toBe(false);
    expect(press(button, 'Enter').defaultPrevented).toBe(true);
    expect(press(button, ' ').defaultPrevented).toBe(true);
    expect(onPreparingTap).toHaveBeenCalledTimes(2);
  });

  it('is a plain download link once ready, and leaves its keys to the browser', () => {
    const onDownloadTap = vi.fn();
    const onPreparingTap = vi.fn();
    const link = mount({ ...READY, onDownloadTap, onPreparingTap });
    link.addEventListener('click', (event) => event.preventDefault());
    expect(link.hasAttribute('role')).toBe(false);
    expect(link.hasAttribute('aria-disabled')).toBe(false);
    expect(link.getAttribute('download')).toBe('merged.pdf');
    expect(press(link, 'Enter').defaultPrevented).toBe(false);
    act(() => link.click());
    expect(onDownloadTap).toHaveBeenCalledTimes(1);
    expect(onPreparingTap).not.toHaveBeenCalled();
  });

  it.each(['error', 'nothing'] as const)('does nothing in the %s state', (state) => {
    const onPreparingTap = vi.fn();
    const button = mount({ state, onPreparingTap });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    act(() => button.click());
    press(button, 'Enter');
    expect(onPreparingTap).not.toHaveBeenCalled();
  });
});
