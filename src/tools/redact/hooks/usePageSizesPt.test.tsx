import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import usePageSizesPt from './usePageSizesPt.ts';

// Closing the document while its sizes are read, with a real PDF, is usePageSizesPt.browser.test.tsx. This is the count for a stalled drawing's report.
describe('how many page sizes have been read so far', () => {
  const PAGES = 3;
  const page = { getViewport: () => ({ width: 612, height: 792 }) };
  const never = () => new Promise(() => {});
  const host = document.createElement('div');
  const sizesRead = { current: 0 };

  function Sizes({ file }: { file: PDFDocumentProxy }) {
    usePageSizesPt(file, PAGES, sizesRead);
    return null;
  }
  /** Shows a document, then lets every answer it already has arrive. */
  const show = async (getPage: (page: number) => Promise<unknown>) => {
    act(() => render(<Sizes file={{ getPage } as unknown as PDFDocumentProxy} />, host));
    await act(drainPromises);
  };

  afterEach(() => act(() => render(null, host)));

  it('starts from none for every document and stops at the page that never answers', async () => {
    sizesRead.current = 9; // left by the document before
    await show(never);
    expect(sizesRead.current).toBe(0);
    await show(async (number) => (number < PAGES ? page : never()));
    expect(sizesRead.current).toBe(2);
  });

  it('leaves out a page whose size could not be read', async () => {
    await show(async (number) => {
      if (number === 1) throw new Error('bad page');
      return page;
    });
    expect(sizesRead.current).toBe(2);
  });

  it('leaves out a late answer about the document before', async () => {
    let answerLate = (_: typeof page) => {};
    await show(() => new Promise<typeof page>((resolve) => { answerLate = resolve; }));
    await show(never);
    answerLate(page);
    await act(drainPromises);
    expect(sizesRead.current).toBe(0);
  });
});
