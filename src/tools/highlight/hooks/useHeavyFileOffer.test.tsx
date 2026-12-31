import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The real hand-off (into fake-indexeddb) and the real hash run; the spies let a test see the call and await its result.
vi.mock('#lib/handoff/sendHandoff.ts', { spy: true });
vi.mock('#lib/drafts/draftSourceId.ts', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

import { reportError } from '#lib/telemetry/errorReport.ts';
import { sendHandoff } from '#lib/handoff/sendHandoff.ts';
import '#lib/handoff/handoffRoute.ts';
import '#lib/handoff/handoffPending.ts';
import { sourceIdForBytes } from '#lib/drafts/draftSourceId.ts';
import { peekHandoff } from '#lib/drafts/draftStore.ts';
import { openNewerStore } from '#lib/drafts/newerStore.test-helper.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { useHeavyFileOffer } from './useHeavyFileOffer.ts';

type Input = Parameters<typeof useHeavyFileOffer>[0];
type Offer = ReturnType<typeof useHeavyFileOffer>;

let container: HTMLElement;
let latest: Offer;
// 200 KB: 2 pages make it a scan, 4 a text book.
const buffer = new Uint8Array(200 * 1024).fill(7).buffer;
const file = new File([buffer], 'heavy.pdf');

function Probe(props: Input) {
  latest = useHeavyFileOffer(props);
  return null;
}
const base: Input = { file, bytes: () => buffer, pages: 2, limitBytes: 1000, killed: false, edited: false };
const mount = (over: Partial<Input> = {}) => act(() => render(<Probe {...base} {...over} />, container));
const settle = () => act(async () => {
  await Promise.allSettled(vi.mocked(sourceIdForBytes).mock.results.map((r) => r.value));
  await drainPromises();
});
const handoffDone = () => act(async () => {
  await Promise.allSettled(vi.mocked(sendHandoff).mock.results.map((r) => r.value));
  await drainPromises();
});
const open = async (over: Partial<Input> = {}) => {
  await mount(over);
  await settle();
};
const close = () => act(() => render(null, container));

/** jsdom registers no worker, so the check follows the browser's own flag. */
// oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no way to go offline
const setOnline = (value: boolean) => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value); };

beforeEach(() => {
  setOnline(true);
  localStorage.clear();
  indexedDB = new IDBFactory();
  vi.mocked(sendHandoff).mockReset();
  vi.mocked(sourceIdForBytes).mockReset();
  vi.mocked(reportError).mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
});
afterEach(() => {
  close();
  container.remove();
});

describe('useHeavyFileOffer', () => {
  it.each([
    [2, 'compress'],
    [4, 'split'],
  ])('offers for a heavy file of %s pages: %s', async (pages, verdict) => {
    await open({ pages });
    expect(latest.verdict).toBe(verdict);
  });

  it('offers nothing for a light file, or before the pages are known', async () => {
    await open({ limitBytes: 100 * 1024 * 1024 });
    expect(latest.verdict).toBeNull();
    await open({ pages: 0 });
    expect(latest.verdict).toBeNull();
  });

  it.each(['compress', 'split'] as const)('accept(%s) parks the original bytes for that tool', async (tool) => {
    await open();
    act(() => latest.accept(tool));
    expect(sendHandoff).toHaveBeenCalledWith(tool, { fileName: 'heavy.pdf', fileType: 'application/pdf', fileBytes: buffer, from: 'highlight-pdf' }, { save: true, proceed: expect.any(Function) });
    expect(latest.busy).toBe(true);
    await handoffDone();
    const parked = await peekHandoff(tool);
    expect(parked?.fileName).toBe('heavy.pdf');
    expect(new Uint8Array(parked!.fileBytes!)).toEqual(new Uint8Array(buffer));
    expect(latest.busy).toBe(false);
  });

  it('announces once', async () => {
    const onOffer = vi.fn();
    await open({ onOffer });
    await open({ onOffer, limitBytes: 999 });
    expect(onOffer.mock.calls).toEqual([['compress']]);
  });

  it('is withdrawn by a mark, and stays withdrawn after undo', async () => {
    await open();
    await open({ edited: true });
    expect(latest.verdict).toBeNull();
    await open();
    expect(latest.verdict).toBeNull();
  });

  it('is not shown for a file already marked', async () => {
    await open({ edited: true });
    expect(latest.verdict).toBeNull();
  });

  it('a mark while the hand-off is under way cancels it and leaves nothing parked', async () => {
    await open();
    act(() => latest.accept('compress'));
    await mount({ edited: true });
    await handoffDone();
    expect(await peekHandoff('compress')).toBeNull();
  });

  it('keepAsIs stays dismissed when the same file opens again', async () => {
    await open();
    act(() => latest.keepAsIs());
    expect(latest.verdict).toBeNull();
    close();
    await open();
    expect(latest.verdict).toBeNull();
  });

  it('is offered again when the same file reopens and was not dismissed', async () => {
    await open();
    close();
    await open();
    expect(latest.verdict).toBe('compress');
  });

  it('shows nothing of the last file on the next one', async () => {
    await open();
    await mount({ file: new File([new ArrayBuffer(8)], 'light.pdf') });
    expect(latest.verdict).toBeNull();
  });

  it('is not offered while the page cannot be opened', async () => {
    setOnline(false);
    await open();
    expect(latest.verdict).toBeNull();
  });

  it('says the tool is not on the device when it went away before the press', async () => {
    await open();
    setOnline(false);
    act(() => latest.accept('split'));
    await handoffDone();
    expect(latest.failed).toBe('unavailable');
    expect(latest.busy).toBe(false);
  });

  it('a failed hand-off sets failed and clears busy', async () => {
    await openNewerStore();
    await open();
    act(() => latest.accept('compress'));
    await handoffDone();
    expect(latest.failed).toBe('error');
    expect(latest.busy).toBe(false);
  });

  it('reports a rejected hash', async () => {
    await open({ bytes: () => ({ [Symbol.toStringTag]: 'ArrayBuffer' }) as unknown as ArrayBuffer });
    expect(latest.verdict).toBeNull();
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', expect.objectContaining({ name: expect.stringMatching(/^HighlightHeavyOffer/) }), 'heavy_offer');
  });
});
