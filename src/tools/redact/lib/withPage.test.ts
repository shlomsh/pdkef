import { describe, expect, it } from 'vitest';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { withPage } from './withPage.ts';

/** A plain stand-in: the helper only calls getPage and cleanup. */
function standIn(onCleanup: () => void = () => {}) {
  const seen = { cleanups: 0, pageNumbers: [] as number[] };
  const page = { cleanup: () => { seen.cleanups += 1; onCleanup(); } } as unknown as PDFPageProxy;
  const doc = { getPage: async (n: number) => { seen.pageNumbers.push(n); return page; } } as unknown as PDFDocumentProxy;
  return { doc, page, seen };
}

describe('withPage', () => {
  it('hands the read the 1-based page and cleans it up after the read resolves', async () => {
    const { doc, page, seen } = standIn();
    const result = await withPage(doc, 3, async (read) => {
      expect(read).toBe(page);
      expect(seen.cleanups).toBe(0);
      return 'text';
    });
    expect(result).toBe('text');
    expect(seen.pageNumbers).toEqual([3]);
    expect(seen.cleanups).toBe(1);
  });

  it('cleans up after a read that throws, and the throw still reaches the caller', async () => {
    const { doc, seen } = standIn();
    await expect(withPage(doc, 1, async () => { throw new Error('read failed'); })).rejects.toThrow('read failed');
    expect(seen.cleanups).toBe(1);
  });

  it('a cleanup that throws hides neither the result nor the read error', async () => {
    const { doc } = standIn(() => { throw new Error('cleanup failed'); });
    await expect(withPage(doc, 1, async () => 7)).resolves.toBe(7);
    await expect(withPage(doc, 1, async () => { throw new Error('read failed'); })).rejects.toThrow('read failed');
  });
});
