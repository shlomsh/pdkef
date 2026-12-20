// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDocument } from 'pdfjs-dist';
import '../../../test/support/realPdfjs.ts';
import useDeletePreviews from './useDeletePreviews.ts';
import { listDeletableObjects } from '../lib/deleteObjects.js';
import { buildPdf } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';

// Spy-through: the shipped pdf.js runs for real; the spy shows what the hook handed getDocument.
vi.mock('pdfjs-dist', { spy: true });
// Spy-through: shows whether the hook reported a failure, while the real reporter still runs.
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

async function twoPageFile() {
  const data = await buildPdf([{ lines: ['One', 'Two'] }, { lines: ['Three', 'Four'] }]);
  const fileBytes = data.slice().buffer as ArrayBuffer;
  const objects = (await listDeletableObjects(fileBytes)) as Array<{ pageIndex: number; start: number; end: number }>;
  const elements = [0, 1].map((pageIndex) => {
    const o = objects.find((x) => x.pageIndex === pageIndex)!;
    return { type: 'delete', pageIndex, start: o.start, end: o.end };
  });
  return { fileBytes, elements };
}
const workersHanded = () => vi.mocked(getDocument).mock.calls.map(([src]) => (src as { worker?: { destroyed: boolean; destroy: () => Promise<void> } }).worker);

function Harness({ fileBytes, elements, onPreviews }: any) {
  onPreviews(useDeletePreviews(fileBytes, elements));
  return null;
}

describe('useDeletePreviews worker (PDK-165)', () => {
  let container: HTMLDivElement | null = null;
  afterEach(() => {
    if (container) {
      act(() => { render(null, container!); });
      container.remove();
      container = null;
    }
  });

  function show(props: { fileBytes: ArrayBuffer | null; elements: unknown[] }, onPreviews: (p: any) => void = () => {}) {
    if (!container) {
      container = document.createElement('div');
      document.body.appendChild(container);
    }
    act(() => { render(h(Harness, { ...props, onPreviews }), container!); });
  }

  it('frees the worker once the last Delete mark is undone', async () => {
    vi.mocked(getDocument).mockClear();
    const { fileBytes, elements } = await twoPageFile();
    let latest: any = null;
    show({ fileBytes, elements }, (p) => { latest = p; });
    await waitUntil(() => latest?.size === 2, { timeout: 3000 });
    const [worker] = workersHanded();

    show({ fileBytes, elements: [] }, (p) => { latest = p; });
    await waitUntil(() => latest?.size === 0, { timeout: 3000 });
    await waitUntil(() => worker!.destroyed, { timeout: 3000 });
  });

  it('never pulls the worker from under a preview still being built when another file opens', async () => {
    vi.mocked(getDocument).mockClear();
    vi.mocked(reportError).mockClear();
    const { fileBytes, elements } = await twoPageFile();
    const other = (await twoPageFile()).fileBytes;
    let latest: any = null;
    show({ fileBytes, elements: elements.slice(0, 1) }, (p) => { latest = p; });
    await waitUntil(() => latest?.size === 1, { timeout: 3000 });
    // A second mark: its page's preview is still opening when the other file opens. jsdom's in-thread pdf.js worker opens
    // a page before any swap can land, so this open is held until the swap is in.
    let letOpen = () => {};
    const held = new Promise<void>((resolve) => { letOpen = resolve; });
    const { getDocument: realGetDocument } = await vi.importActual<typeof import('pdfjs-dist')>('pdfjs-dist');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: only a held open shows the order of a swap and a worker release.
    vi.mocked(getDocument).mockImplementationOnce((src) => {
      const task = realGetDocument(src);
      const opened = task.promise;
      Object.defineProperty(task, 'promise', { value: held.then(() => opened) });
      return task;
    });
    show({ fileBytes, elements });
    await waitUntil(() => vi.mocked(getDocument).mock.calls.length > 1, { timeout: 3000 });
    const [worker] = workersHanded();
    // The rebuild's loading task: open, neither done nor let go, when the other file comes.
    const tasks = vi.mocked(getDocument).mock.results.slice(1).map(({ value }) => value as { promise: Promise<unknown>; destroyed: boolean });
    const settled = new Set<unknown>();
    for (const task of tasks) void task.promise.then(() => settled.add(task), () => settled.add(task));
    const finished = () => tasks.every((task) => task.destroyed || settled.has(task));
    expect(finished(), 'the swap lands while the preview is still opening').toBe(false);
    let finishedWhenDestroyed: boolean | null = null;
    // Spy-through: records when the hook destroys the worker; the real destroy still runs.
    const destroy = worker!.destroy.bind(worker);
    worker!.destroy = () => { finishedWhenDestroyed = finished(); return destroy(); };
    show({ fileBytes: other, elements: [] });
    letOpen();

    await waitUntil(() => worker!.destroyed, { timeout: 5000 });
    expect(finishedWhenDestroyed, 'the worker outlived the preview opening on it').toBe(true);
    expect(vi.mocked(reportError), 'a build for the file before is not an error').not.toHaveBeenCalled();
  });

  it('opens every page preview on one shared pdf.js worker, destroyed with the hook', async () => {
    vi.mocked(getDocument).mockClear();
    const data = await buildPdf([{ lines: ['One', 'Two'] }, { lines: ['Three', 'Four'] }]);
    const fileBytes = data.slice().buffer as ArrayBuffer;
    const objects = (await listDeletableObjects(fileBytes)) as Array<{ pageIndex: number; start: number; end: number }>;
    const elements = [0, 1].map((pageIndex) => {
      const o = objects.find((x) => x.pageIndex === pageIndex)!;
      return { type: 'delete', pageIndex, start: o.start, end: o.end };
    });
    let latest: any = null;
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => { render(h(Harness, { fileBytes, elements, onPreviews: (p: unknown) => { latest = p; } }), container!); });
    await waitUntil(() => latest?.size === 2, { timeout: 3000 });

    const workers = vi.mocked(getDocument).mock.calls.map(([src]) => (src as { worker?: { destroyed: boolean } }).worker);
    expect(workers).toHaveLength(2);
    expect(workers[0]).toBeDefined();
    expect(workers[1]).toBe(workers[0]);
    expect(workers[0]!.destroyed).toBe(false);

    act(() => { render(null, container!); });
    await waitUntil(() => workers[0]!.destroyed, { timeout: 3000 });
  });
});
