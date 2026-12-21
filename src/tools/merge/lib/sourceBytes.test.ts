import { describe, expect, it } from 'vitest';
import { keepSourceBytes, readSourceBytes } from './sourceBytes.ts';

/** A file that counts its reads, and fails them while told to. */
class CountedFile extends File {
  reads = 0;
  failing = false;

  override arrayBuffer(): Promise<ArrayBuffer> {
    this.reads += 1;
    return this.failing ? Promise.reject(new DOMException('x', 'NotReadableError')) : super.arrayBuffer();
  }
}

describe('readSourceBytes', () => {
  it('reads a file once and hands every later ask the same bytes, even once the file is gone', async () => {
    const file = new CountedFile(['%PDF-1.7 a'], 'a.pdf');
    const first = await readSourceBytes(file);
    file.failing = true;
    expect(await readSourceBytes(file)).toBe(first);
    expect(file.reads).toBe(1);
  });

  it('keeps no failed read: asking again reads the file again', async () => {
    const file = new CountedFile(['%PDF-1.7 a'], 'a.pdf');
    file.failing = true;
    await expect(readSourceBytes(file)).rejects.toMatchObject({ name: 'NotReadableError' });
    file.failing = false;
    expect(new TextDecoder().decode(await readSourceBytes(file))).toBe('%PDF-1.7 a');
    expect(file.reads).toBe(2);
  });

  it('reads nothing for a file whose bytes it was given', async () => {
    const stored = new TextEncoder().encode('%PDF-1.7 stored').buffer as ArrayBuffer;
    const file = new CountedFile([stored], 'restored.pdf');
    keepSourceBytes(file, stored);
    expect(await readSourceBytes(file)).toBe(stored);
    expect(file.reads).toBe(0);
  });
});
