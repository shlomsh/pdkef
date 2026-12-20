import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getDocument } from 'pdfjs-dist';
import '../../test/support/realPdfjs.ts';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { waitUntil } from '../../test/support/waitUntil.ts';
import { probeReader, workerAnswer } from './stallFacts.ts';

// The shipped pdf.js runs for real (on its main-thread worker, the only one Node has), set up as the app sets it up.
beforeAll(async () => { await getPdfjs(); });

describe('probeReader: does the PDF reader itself work on this device?', () => {
  let stop = () => {};
  afterEach(() => stop());

  it('opens the tiny built-in PDF, says how long that took, and releases it', async () => {
    const opened: ReturnType<typeof getDocument>[] = [];
    const probe = probeReader((source) => { const task = getDocument(source); opened.push(task); return task; });
    stop = probe.stop;
    expect(probe.facts()).toEqual({ probe: 'no_answer' });
    await waitUntil(() => probe.facts().probe !== 'no_answer');
    expect(probe.facts()).toEqual({ probe: 'opened', probe_ms: expect.any(Number) });
    await waitUntil(() => opened[0].destroyed);
  });

  it('a reader that rejects the known-good file has failed', async () => {
    const probe = probeReader(() => getDocument({ data: new Uint8Array([1, 2, 3]) }));
    stop = probe.stop;
    await waitUntil(() => probe.facts().probe !== 'no_answer');
    expect(probe.facts()).toMatchObject({ probe: 'failed' });
  });

  it('a reader that throws has failed, and nothing reaches the caller', () => {
    const probe = probeReader(() => { throw new RangeError('out of memory'); });
    expect(probe.facts()).toMatchObject({ probe: 'failed' });
    expect(() => probe.stop()).not.toThrow();
  });
});

describe('workerAnswer: did the reader\'s worker ever reply?', () => {
  it('silent until it does, then says it is the main-thread stand-in', async () => {
    const task = getDocument({ data: new Uint8Array([1]) });
    void task.promise.catch(() => {}); // reason: the file is junk on purpose, only the worker matters here
    const answer = workerAnswer(task);
    expect(answer()).toBe('silent');
    await waitUntil(() => answer() !== 'silent');
    expect(answer()).toBe('main_thread');
    await task.destroy();
  });

  it('unknown when pdf.js no longer keeps its worker there', () => {
    expect(workerAnswer({} as never)()).toBe('unknown');
  });
});
