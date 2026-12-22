import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { usePdfShare } from '#lib/output/usePdfShare.js';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import type { SignedExport } from '../lib/exportHandoff.ts';
import { englishSignMessages } from '../messages';
import type { SignLifecycleAction } from '../state/signState.ts';
import { useExportRun } from './useExportRun.ts';

// PDK-208: pressing Download while still typing commits the field on the way down (blur) and
// presses the button on the way up (click). The click comes right after the render that brought
// the edit, and before Preact's passive effects, which run after paint, up to 35 ms later. These
// tests press in that gap: they render an edit outside `act`, which would flush the effects.

type Run = ReturnType<typeof useExportRun>;
type Share = ReturnType<typeof usePdfShare>;

const file = new File(['pdf'], 'form.pdf', { type: 'application/pdf' });

describe('useExportRun: a press right after an edit', () => {
  let root: HTMLElement;
  let run: Run;
  let share: Share;
  let actions: SignLifecycleAction[];
  let preparedExportRef: { current: SignedExport | null };
  let sheets: File[][];
  let passiveEffectsRan: () => void;

  const lifecycleDispatch = (action: SignLifecycleAction) => { actions.push(action); };

  function Harness({ revision }: { revision: number }) {
    share = usePdfShare();
    run = useExportRun({
      file, documentRevision: revision, lifecycleDispatch, clearPrepared: share.clearPrepared, preparedExportRef, messages: englishSignMessages,
    });
    // Declared last, so it runs after every passive effect of the hook under test.
    useEffect(() => { passiveEffectsRan(); }, [revision]);
    return null;
  }

  /** Renders an edit; the promise settles once that render's after-paint effects have run. */
  const editTo = (revision: number): Promise<void> => {
    const ran = Promise.withResolvers<void>();
    passiveEffectsRan = ran.resolve;
    render(<Harness revision={revision} />, root);
    return ran.promise;
  };

  beforeEach(() => {
    root = document.createElement('div');
    actions = [];
    sheets = [];
    preparedExportRef = { current: null };
    passiveEffectsRan = () => {};
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: (data: { files: File[] }) => { sheets.push(data.files); return Promise.resolve(); },
    });
    act(() => render(<Harness revision={0} />, root));
    actions = [];
  });
  afterEach(() => {
    act(() => render(null, root));
    delete (navigator as { share?: unknown }).share;
  });

  it('keeps the export started by that press, and does not say an edit interrupted it', async () => {
    const effects = editTo(1);
    const ticket = run.exportRun.begin(); // what Download does first
    await effects;
    expect(ticket.isCurrent()).toBe(true);
    expect(actions.map((action) => action.type)).not.toContain('EXPORT_INTERRUPTED');
  });

  it('never hands over the file prepared before that edit', async () => {
    const stale: SignedExport = { blob: new Blob(['before the edit']), name: 'signed_form.pdf', revision: 0 };
    preparedExportRef.current = stale;
    act(() => { share.prepare(stale.blob, stale.name); });

    const effects = editTo(1);
    await drainPromises(); // the press is a later task: renders already queued have run
    await share.sharePrepared();
    expect(sheets).toEqual([]);
    expect(share.downloadPrepared()).toBe(false);
    expect(preparedExportRef.current).toBeNull();
    await effects;
  });

  it('still retires an export that was running before the edit, and says so', async () => {
    const ticket = run.exportRun.begin();
    await editTo(1);
    expect(ticket.isCurrent()).toBe(false);
    expect(actions.map((action) => action.type)).toContain('EXPORT_INTERRUPTED');
  });
});
