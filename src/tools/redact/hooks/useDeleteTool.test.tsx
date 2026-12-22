// @vitest-environment jsdom
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useDeleteTool, { type UseDeleteToolResult } from './useDeleteTool.ts';
import { PDFDocument } from '@cantoo/pdf-lib';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import type { RedactElement } from '../lib/redactElements.ts';

// A real five-page PDF that draws one embedded picture on every page: the logo the hook finds for itself.
const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
async function logoOnEveryPage(draws = 1, pages = 5): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const png = await doc.embedPng(Uint8Array.from(atob(PNG_1X1_BASE64), (c) => c.charCodeAt(0)));
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage([200, 200]);
    for (let draw = 0; draw < draws; draw += 1) page.drawImage(png, { x: 10, y: 10, width: 20, height: 20 });
  }
  const saved = await doc.save();
  return saved.buffer.slice(saved.byteOffset, saved.byteOffset + saved.byteLength) as ArrayBuffer;
}

describe('useDeleteTool: the same image on other pages', () => {
  let container: HTMLDivElement;
  afterEach(() => { act(() => { render(null, container); }); container.remove(); });

  // Mounts the hook on the real file; resolves once it has found the logo on all five pages.
  async function mountOnLogoPdf(draws = 1, pages = 5) {
    container = document.createElement('div');
    const fileBytes = await logoOnEveryPage(draws, pages);
    const file = new File([fileBytes], 'logo.pdf', { type: 'application/pdf' });
    const pdfDocument = {} as never; // identity only: the logo is a picture, so no page text is read from it
    let tool!: UseDeleteToolResult;
    const add = vi.fn();
    let elements: RedactElement[] = [];
    function Harness() {
      tool = useDeleteTool({
        elements, file, fileBytes, pdfDocument,
        pageWrapperRefs: { current: [] }, add, announce: () => {}, disarmTool: () => {}, deleteArmed: true,
      });
      return null;
    }
    act(() => { render(h(Harness, {}), container); });
    await waitUntil(() => tool.deletableObjects.length === pages * draws);
    const keep = (next: RedactElement[]) => { elements = next; act(() => { render(h(Harness, {}), container); }); };
    return { get tool() { return tool; }, add, keep };
  }

  it('offers Every page, which adds one entry for pages 2-5', async () => {
    const mounted = await mountOnLogoPdf();
    const logo = mounted.tool.deletableObjects.find((o) => o.pageIndex === 0)!;

    act(() => { mounted.tool.markObject(logo); });
    expect(mounted.add).toHaveBeenCalledTimes(1);
    const [first, firstOptions] = mounted.add.mock.calls[0];
    expect(first).toHaveLength(1);
    expect(firstOptions.description).toBe('Deleted an image');
    expect(firstOptions.chipMessage).toBe('Deleted an image, also on 4 other pages');
    expect(firstOptions.undoExtra.label).toBe('Every page');

    act(() => { firstOptions.undoExtra.onSelect(); });
    expect(mounted.add).toHaveBeenCalledTimes(2);
    const [rest, restOptions] = mounted.add.mock.calls[1];
    expect(rest.map((e: { pageIndex: number }) => e.pageIndex)).toEqual([1, 2, 3, 4]);
    expect(restOptions.description).toBe('Deleted the image on every page');
    expect(restOptions.undoExtra).toBeUndefined();
  });

  it('offers nothing for a drag over several objects', async () => {
    const mounted = await mountOnLogoPdf();
    const [a, b] = mounted.tool.deletableObjects;
    act(() => { mounted.tool.markObjects([a, b]); });
    expect(mounted.add.mock.calls[0][1].undoExtra).toBeUndefined();
  });

  it('counts the twin of a marked object as marked, so no hover target is left', async () => {
    const mounted = await mountOnLogoPdf(2, 2);
    const [a, twin, other] = mounted.tool.deletableObjects;
    act(() => { mounted.tool.markObject(a); });
    mounted.keep(mounted.add.mock.calls[0][0]);
    expect([...mounted.tool.markedForDeletionIds].sort()).toEqual([a.id, twin.id].sort());
    expect(mounted.tool.markedForDeletionIds.has(other.id)).toBe(false);
  });

  it('finds a saved mark by the bytes it removes, whatever id the scan gives them now', async () => {
    const mounted = await mountOnLogoPdf(1, 2);
    const [first, second] = mounted.tool.deletableObjects;
    act(() => { mounted.tool.markObject(second); });
    const [[mark]] = mounted.add.mock.calls[0];
    mounted.keep([{ ...mark, sourceObjectId: first.id }]);
    expect([...mounted.tool.markedForDeletionIds]).toEqual([second.id]);
  });

  it('marks each place once when a dragged box holds both copies', async () => {
    const mounted = await mountOnLogoPdf(2, 1);
    act(() => { mounted.tool.markObjects(mounted.tool.deletableObjects); });
    const [created, options] = mounted.add.mock.calls[0];
    expect(created).toHaveLength(1);
    expect(options.description).toBe('Deleted an image');
  });

  it('leaves the twins out of Every page, and takes one of each on the other pages', async () => {
    const mounted = await mountOnLogoPdf(2, 3);
    act(() => { mounted.tool.markObject(mounted.tool.deletableObjects[0]); });
    const [first, options] = mounted.add.mock.calls[0];
    expect(options.chipMessage).toBe('Deleted an image, also on 2 other pages');
    mounted.keep(first);
    act(() => { options.undoExtra.onSelect(); });
    const [rest] = mounted.add.mock.calls[1];
    expect(rest.map((e: { pageIndex: number }) => e.pageIndex)).toEqual([1, 2]);
  });
});
