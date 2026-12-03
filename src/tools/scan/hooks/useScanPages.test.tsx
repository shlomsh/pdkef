import { render } from 'preact';
import { useReducer } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHUNK_FAILURE_EVENT } from '#lib/app/chunkFailureHandoff.ts';
import { useScanBoard } from './useScanBoard.ts';
import { useScanPages } from './useScanPages.ts';
import { useScanRefs } from './useScanRefs.ts';
import { useScanSettings } from './useScanSettings.ts';
import { newPage, processArgs } from '../lib/scanPages.ts';
import * as pipeline from '../lib/scanPipeline.ts';
import { FULL_QUAD } from '../lib/quad.ts';
import { initialScanState, reduceScan } from '../state/scanState.ts';
import type { ScanWork } from '../state/scanWork.ts';
import { installToolHarness, type ToolHarness } from '../../../test/harness/toolHarness.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { brokenPhoto } from '../../../test/support/scanPhotos.ts';

// The pipeline runs for real; the spy only lets a test see whether its warp was asked for.
vi.mock('../lib/scanPipeline.ts', { spy: true });

describe('useScanPages', () => {
  let harness: ToolHarness;
  let host: HTMLDivElement;
  let pages: ReturnType<typeof useScanPages>;
  let work: ScanWork;
  let board: ReturnType<typeof useScanBoard>;
  let online = true;
  // One target for the render that built the callbacks (they capture it once); a test adds its listener.
  let chunkTarget = new EventTarget();

  // The hooks the island builds it from, none of them replaced. The page list stays empty: no page is
  // watched for a result, so a test hands the queue the one run it looks at.
  function Probe() {
    const [, dispatch] = useReducer(reduceScan, initialScanState);
    const settings = useScanSettings();
    board = useScanBoard();
    const refs = useScanRefs();
    work = refs.work;
    pages = useScanPages({ pages: [], setPages: () => undefined, work, unmountedRef: refs.unmountedRef, dispatch, settings, ...board, isOnline: () => online, chunkFailureTarget: chunkTarget });
    return null;
  }

  beforeEach(() => {
    online = true;
    chunkTarget = new EventTarget();
    harness = installToolHarness({ trackIndexedDb: true });
    host = document.createElement('div');
    act(() => { render(<Probe />, host); });
  });

  afterEach(async () => {
    act(() => { render(null, host); });
    // The draft restore and the hand-off intake read IndexedDB: they must end while the DOM still exists.
    await harness.settle();
    harness.restore();
    vi.mocked(pipeline.processPage).mockClear();
  });

  it('skips work a newer corner made stale before its turn came', async () => {
    const page = newPage(brokenPhoto('a.jpg'), 'document');
    work.pages = [page];
    const started = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    // The queue is busy with one job, so the page's run waits behind it.
    const busy = work.enqueue(async () => { started.resolve(); await gate.promise; });
    await started.promise;
    const run = pages.processed(page);
    const outcome = run.then(() => 'ran', (err: unknown) => (err as Error).name);
    work.pages = [{ ...page, quad: [{ x: 0.1, y: 0.1 }, FULL_QUAD[1], FULL_QUAD[2], FULL_QUAD[3]] }];
    gate.resolve();
    await busy;
    expect(await outcome).toBe('AbortError');
    expect(pipeline.processPage).not.toHaveBeenCalled();
  });

  // MEM-44: the pipeline chunk failing to load with no connection is not an unreadable photo.
  describe('the pipeline chunk could not be fetched', () => {
    const chunkFailure = () => new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/scanPipeline.js');
    const addOne = async (failure: Error = chunkFailure()) => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the chunk fails only when the network is gone, which jsdom cannot show.
      vi.mocked(pipeline.inspectPhoto).mockRejectedValueOnce(failure);
      act(() => { pages.addFiles([brokenPhoto('a.jpg')]); });
      await waitUntil(() => expect(pipeline.inspectPhoto).toHaveBeenCalled());
      await harness.flush();
      await act(async () => { await work.enqueue(async () => undefined); });
    };

    it('offline: leaves the offline notice and reports nothing', async () => {
      online = false;
      await addOne();
      expect(board.rejectedFiles).toEqual([{ name: 'a.jpg', reason: 'offline' }]);
      expect(harness.reports()).toEqual([]);
    });

    it('online: the same failure is reported and no offline notice shows', async () => {
      await addOne();
      expect(board.rejectedFiles).toEqual([]);
      expect(harness.reports()).toMatchObject([{ area: 'pdf_tool_run', step: 'scan_inspect_photo' }]);
    });

    // PDK-134: a stale-build chunk failure online goes to the reload path first.
    const listening = (prevent: boolean) => {
      let heard = 0;
      chunkTarget.addEventListener(CHUNK_FAILURE_EVENT, (e) => { heard++; if (prevent) e.preventDefault(); });
      return () => heard;
    };

    it('online, handed over and taken: no notice, no report', async () => {
      const heard = listening(true);
      await addOne();
      expect(heard()).toBe(1);
      expect(board.rejectedFiles).toEqual([]);
      expect(harness.reports()).toEqual([]);
    });

    it('online, handed over and declined: reported as before', async () => {
      const heard = listening(false);
      await addOne();
      expect(heard()).toBe(1);
      expect(board.rejectedFiles).toEqual([]);
      expect(harness.reports()).toMatchObject([{ step: 'scan_inspect_photo' }]);
    });

    it('a damaged photo online: reported as before, the listener is not called', async () => {
      const heard = listening(true);
      await addOne(new Error('bad image'));
      expect(heard()).toBe(0);
      expect(harness.reports()).toMatchObject([{ step: 'scan_inspect_photo' }]);
    });

    it('offline: the offline notice, the listener is not called', async () => {
      online = false;
      const heard = listening(true);
      await addOne();
      expect(heard()).toBe(0);
      expect(board.rejectedFiles).toEqual([{ name: 'a.jpg', reason: 'offline' }]);
    });
  });

  it('runs the warp with the page\'s own arguments when nothing moved before its turn', async () => {
    const page = newPage(brokenPhoto('a.jpg'), 'document');
    work.pages = [page];
    await pages.processed(page).catch(() => undefined);
    expect(pipeline.processPage).toHaveBeenCalledTimes(1);
    expect(vi.mocked(pipeline.processPage).mock.calls[0]).toEqual(processArgs(page));
  });
});
