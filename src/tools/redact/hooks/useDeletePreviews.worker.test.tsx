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

// Spy-through: the shipped pdf.js runs for real; the spy shows what the hook handed getDocument.
vi.mock('pdfjs-dist', { spy: true });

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
