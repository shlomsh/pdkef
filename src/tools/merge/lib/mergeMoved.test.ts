import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { inspectPdf, mergePdfs } from './merge.js';
import { readSourceBytes } from './sourceBytes.ts';
import '#editor/adapters/pdf/keptPages.ts'; // loaded here, not inside a test's timeout

const fixture = (name: string) => {
  const bytes = fs.readFileSync(path.resolve(__dirname, '../../../lib/__fixtures__', name));
  return new File([bytes], name, { type: 'application/pdf' });
};

class GoneFile extends File {
  constructor(private readonly errorName: string) {
    super(['x'], 'gone.pdf', { type: 'application/pdf' });
  }
  override arrayBuffer(): Promise<ArrayBuffer> {
    return Promise.reject(new DOMException('x', this.errorName));
  }
}

describe('a source file that moved or changed on disk', () => {
  it.each(['NotFoundError', 'NotReadableError'])('inspectPdf reports %s as reason "moved"', async (name) => {
    await expect(inspectPdf(new GoneFile(name), 3)).rejects.toMatchObject({ name: 'MergeFileError', reason: 'moved', fileIndex: 3 });
  });

  // PDK-170: the read when a file is added is its one read; the merge uses those bytes, whatever the disk holds by then.
  it('mergePdfs merges a file from the bytes inspectPdf read, after the file is gone from disk', async () => {
    const added = fixture('num-2.pdf');
    let reads = 0;
    const moving = new (class extends File {
      override arrayBuffer(): Promise<ArrayBuffer> {
        reads += 1;
        return reads === 1 ? super.arrayBuffer() : Promise.reject(new DOMException('x', 'NotFoundError'));
      }
    })([added], added.name, { type: 'application/pdf' });
    const { pageCount } = await inspectPdf(moving, 1);
    const first = fixture('num-1.pdf');
    const merged = await PDFDocument.load(await (await mergePdfs([first, moving])).arrayBuffer());
    expect(merged.getPageCount()).toBe((await inspectPdf(first)).pageCount + pageCount);
    expect(reads).toBe(1);
    // Nothing on the way handed the shared buffer off (pdf.js would detach it): it is still whole.
    expect((await readSourceBytes(moving)).byteLength).toBe(moving.size);
  });

  it('keeps any other read failure unreadable', async () => {
    class BrokenFile extends File {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return Promise.reject(new TypeError('x'));
      }
    }
    await expect(inspectPdf(new BrokenFile(['x'], 'b.pdf', { type: 'application/pdf' }))).rejects.toMatchObject({ reason: 'unreadable' });
  });
});
