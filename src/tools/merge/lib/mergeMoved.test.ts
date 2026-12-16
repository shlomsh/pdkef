import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { inspectPdf, mergePdfs } from './merge.js';

const fixture = (name: string) => {
  const bytes = fs.readFileSync(path.resolve(__dirname, '../../../lib/__fixtures__', name));
  return new File([bytes], name, { type: 'application/pdf' });
};

// oxlint-disable-next-line landmines/no-test-doubles -- Forced: a file moved on disk after it was added. The browser keeps the File object and fails the read.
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

  it.each(['NotFoundError', 'NotReadableError'])('mergePdfs reports %s as reason "moved" at the file\'s index', async (name) => {
    await expect(mergePdfs([fixture('num-1.pdf'), new GoneFile(name)])).rejects.toMatchObject({ name: 'MergeFileError', reason: 'moved', fileIndex: 1 });
  });

  it('keeps any other read failure unreadable', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a read failing for another reason than a gone file
    class BrokenFile extends File {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return Promise.reject(new TypeError('x'));
      }
    }
    await expect(inspectPdf(new BrokenFile(['x'], 'b.pdf', { type: 'application/pdf' }))).rejects.toMatchObject({ reason: 'unreadable' });
  });
});
