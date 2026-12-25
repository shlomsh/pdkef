import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockNativeFileShare } from '../test/support/mockFileShare.js';
import { drainPromises } from '../test/support/drainPromises.ts';
import { createDownloadUrl, revokeDownloadUrl, saveThroughSheet } from '#lib/output/homeScreenSave.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import SaveReadyDialog from './SaveReadyDialog.tsx';
import { englishShellMessages } from './shellMessages';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

const pdf = () => new Blob(['%PDF-1.4'], { type: 'application/pdf' });
const refusal = (name: string) => new DOMException('no', name);
const setNavigator = (key: string, value: unknown) => Object.defineProperty(navigator, key, { configurable: true, value });

/** PDK-200: PDkef opened from its iPhone Home Screen icon, where a download link would open the file over the tool. */
describe('a download in the iPhone Home Screen app', () => {
  let container: HTMLElement;
  let native: ReturnType<typeof mockNativeFileShare>;
  let url: string;
  let heard: number;
  /** Names of the files that reached the browser as an ordinary link. */
  let opened: string[];
  const onBrowser = (event: Event) => {
    const link = (event.target as Element).closest?.('a');
    if (link && !event.defaultPrevented) opened.push(link.download);
    event.preventDefault(); // jsdom would try to navigate
  };
  const mount = (standalone: boolean) => {
    setNavigator('userAgent', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1');
    setNavigator('standalone', standalone);
    url = createDownloadUrl(pdf());
    act(() => render(
      <>
        <a href={url} download="signed.pdf" onClick={() => { heard += 1; }}><span id="word">Download</span></a>
        <SaveReadyDialog messages={englishShellMessages} />
      </>, container));
  };
  const tap = (selector: string) => act(async () => { container.querySelector<HTMLElement>(selector)!.click(); await drainPromises(); });
  const button = (text: string) => [...container.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
  const isAsking = () => container.querySelector<HTMLDialogElement>('dialog')!.open;

  beforeEach(() => {
    native = mockNativeFileShare();
    heard = 0;
    opened = [];
    vi.mocked(reportError).mockClear();
    window.addEventListener('click', onBrowser);
    container = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    revokeDownloadUrl(url);
    window.removeEventListener('click', onBrowser);
    native.restore();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: removes the iPhone user agent set in mount, restoring jsdom's own
    Reflect.deleteProperty(navigator, 'userAgent');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: removes the iOS-only flag set in mount, which jsdom has not
    Reflect.deleteProperty(navigator, 'standalone');
  });

  it('opens the share sheet with the PDF, and the tool hears the tap once the file was taken', async () => {
    mount(true);
    await tap('#word');
    const [file] = (native.share.mock.calls as unknown as [{ files: File[] }][])[0][0].files;
    expect([file.name, file.type, file.size]).toEqual(['signed.pdf', 'application/pdf', 8]);
    expect(native.share).toHaveBeenCalledTimes(1);
    expect([heard, opened]).toEqual([1, []]);
  });

  it('tells the tool nothing when the person closes the sheet, and the next tap opens it again', async () => {
    mount(true);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, a rejected sheet is the closed one
    native.share.mockRejectedValueOnce(refusal('AbortError'));
    await tap('a');
    expect([heard, opened, isAsking()]).toEqual([0, [], false]);
    await tap('a');
    expect([heard, opened]).toEqual([1, []]);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('leaves the link to Safari itself, which asks to download', async () => {
    mount(false);
    await tap('a');
    expect(native.share).not.toHaveBeenCalled();
    expect([heard, opened]).toEqual([1, ['signed.pdf']]);
  });

  it.each([['Save', true, 2], ['Cancel', false, 1]])('asks for one more tap when the file outlived its own: %s', async (answer, saved, shares) => {
    mount(true);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, this is iOS refusing a sheet without a fresh tap
    native.share.mockRejectedValueOnce(refusal('NotAllowedError'));
    let result: Promise<boolean>;
    await act(async () => { result = saveThroughSheet(pdf(), 'redacted.pdf'); await drainPromises(); });
    expect(isAsking()).toBe(true);
    expect(container.querySelector('dialog')!.textContent).toContain('Your file is ready');
    await act(async () => { button(answer).click(); await drainPromises(); });
    expect(await result!).toBe(saved);
    expect(native.share).toHaveBeenCalledTimes(shares);
    expect([isAsking(), opened]).toEqual([false, []]);
  });

  it.each([
    ['at once', ['InvalidStateError']],
    ['after the tap it asked for', ['NotAllowedError', 'InvalidStateError']],
  ])('asks again, and never opens the file over the tool, when an earlier sheet is still unanswered: %s', async (_when, refusals) => {
    mount(true);
    for (const name of refusals) {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, this is iOS refusing a second sheet
      native.share.mockRejectedValueOnce(refusal(name));
    }
    let result: Promise<boolean>;
    await act(async () => { result = saveThroughSheet(pdf(), 'redacted.pdf'); await drainPromises(); });
    if (refusals.length > 1) await act(async () => { button('Save').click(); await drainPromises(); });
    expect([isAsking(), opened]).toEqual([true, []]);
    await act(async () => { button('Save').click(); await drainPromises(); });
    expect(await result!).toBe(true);
    expect([isAsking(), opened]).toEqual([false, []]);
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.objectContaining({ name: 'ShareRefused' }), 'save_through_sheet');
  });

  it('asks only once about a sheet iOS never releases, then hands the file over as before', async () => {
    mount(true);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, this is iOS never releasing a sheet
    native.share.mockRejectedValue(refusal('InvalidStateError'));
    let result: Promise<boolean>;
    await act(async () => { result = saveThroughSheet(pdf(), 'redacted.pdf'); await drainPromises(); });
    await act(async () => { button('Save').click(); await drainPromises(); });
    expect([isAsking(), opened]).toEqual([false, ['redacted.pdf']]);
    expect(await result!).toBe(false);
  });

  it('lets go of a waiting save when the page part that asks is gone', async () => {
    mount(true);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, this is iOS refusing a sheet without a fresh tap
    native.share.mockRejectedValueOnce(refusal('NotAllowedError'));
    let result: Promise<boolean>;
    await act(async () => { result = saveThroughSheet(pdf(), 'redacted.pdf'); await drainPromises(); });
    act(() => render(null, container));
    expect(await result!).toBe(false);
  });

  it('still hands the file over, and reports it, when the sheet fails for another reason, but never as saved', async () => {
    mount(true);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigator.share, a rejected sheet is the broken one
    native.share.mockRejectedValueOnce(refusal('DataError'));
    await tap('a');
    expect([heard, opened]).toEqual([0, ['signed.pdf']]);
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.objectContaining({ name: 'ShareRefused' }), 'save_through_sheet');
  });
});
