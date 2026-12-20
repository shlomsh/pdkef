import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PdfRedactTool from './PdfRedactTool.tsx';
import { englishRedactMessages } from './messages.ts';
import { startGesture } from '#lib/gestures/controller.ts';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { installBrowserToolHarness } from '../../test/harness/browserToolHarness.ts';
import { answerNetwork } from '../../test/support/network.browser.ts';
import { useRedactSuite } from '../../test/support/redactTool.browser.tsx';

answerNetwork();

vi.mock('#lib/gestures/controller.ts', { spy: true });
const { startGesture: realStartGesture } = await vi.importActual<typeof import('#lib/gestures/controller.ts')>('#lib/gestures/controller.ts');

// PDK-161. Only a real browser shows an error escaping an IndexedDB success callback.
describe('PdfRedactTool when the device refuses to store the draft', () => {
  const { s, loadFileAndGetDrawArea, drawBox } = useRedactSuite({
    Tool: PdfRedactTool,
    checking: englishRedactMessages.check.checking,
    gestureEntry: { spy: startGesture, real: realStartGesture },
    installToolHarness: installBrowserToolHarness,
    waitUntil,
  });

  const uncaught: string[] = [];
  const recordUncaught = (event: ErrorEvent) => { uncaught.push(String(event.message)); event.preventDefault(); };
  afterEach(() => { window.removeEventListener('error', recordUncaught); uncaught.length = 0; });

  it('says "Draft not saved", reports each refused write once, and lets nothing escape', async () => {
    window.addEventListener('error', recordUncaught);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the browser's out-of-memory refusal cannot be produced on demand.
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('Data cannot be cloned, out of memory.', 'DataCloneError');
    });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the failure is logged; the log is only noise here.
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const drawArea = await loadFileAndGetDrawArea();
    await drawBox(drawArea, 50, 200, 200, 500);
    await waitUntil(() => expect(s.container.textContent).toContain('Draft not saved'));

    await act(async () => { await s.harness.flush(); });
    expect(uncaught).toEqual([]);
    // A throw from this file has no site stack frame, so each report is a "dropped" record here.
    expect(s.harness.reports().map(({ area, step }) => `${area} ${step}`)).toEqual([
      'drafts cache_recent_file',
      'drafts save_draft',
    ]);
  });
});
