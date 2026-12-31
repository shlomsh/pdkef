import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '../../../test/support/realPdfjs.ts';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { keepSaveWorker, withSaveWorker } from './saveWorker.ts';

const lib = await getPdfjs();
const used = () => withSaveWorker(lib, async (worker) => worker);

describe('withSaveWorker', () => {
  let stop: () => void;
  beforeEach(async () => {
    stop = keepSaveWorker();
    await getPdfjs();
  });
  afterEach(() => stop());

  it('hands the drawing, the check and the next save the same worker', async () => {
    const first = await used();
    expect(await used()).toBe(first);
    expect(first.destroyed).toBe(false);
  });

  it('gives the result before the document has closed, and hands the worker on only after', async () => {
    let close = () => {};
    const closed = new Promise<void>((resolve) => { close = resolve; });
    const first = await withSaveWorker(lib, async (worker, closing) => {
      closing(closed);
      return worker;
    });
    close();
    await closed.then(() => {}).then(() => {}).then(() => {});
    expect(await used()).toBe(first);
    const stuck = await withSaveWorker(lib, async (worker, closing) => {
      closing(new Promise(() => {}));
      return worker;
    });
    expect(await used()).not.toBe(stuck);
  });

  it('gives work beside a running or stuck save its own worker, and keeps only one after', async () => {
    let finish = () => {};
    const running = withSaveWorker(lib, (worker) => new Promise<typeof worker>((resolve) => { finish = () => resolve(worker); }));
    const beside = await used();
    finish();
    const first = await running;
    expect(beside).not.toBe(first);
    expect([first.destroyed, beside.destroyed]).toEqual([true, false]);
    expect(await used()).toBe(beside);
  });

  it('throws away the worker of work that failed, and passes the failure on', async () => {
    let failed = await used();
    await expect(withSaveWorker(lib, async (worker) => { failed = worker; throw new Error('worker gone'); })).rejects.toThrow('worker gone');
    expect(failed.destroyed).toBe(true);
    expect((await used()).destroyed).toBe(false);
  });

  it('lets the document of failed work finish closing before its worker goes', async () => {
    let close = () => {};
    const closed = new Promise<void>((resolve) => { close = resolve; });
    let failed = await used();
    await expect(withSaveWorker(lib, async (worker, closing) => { failed = worker; closing(closed); throw new Error('page 3'); })).rejects.toThrow('page 3');
    expect(failed.destroyed).toBe(false);
    close();
    await closed.then(() => {}).then(() => {}).then(() => {});
    expect(failed.destroyed).toBe(true);
  });

  it('leaves no unhandled rejection when a worker is freed before it was ready', async () => {
    class FreedEarly extends lib.PDFWorker {
      override get promise() { return Promise.reject(new Error('Worker was destroyed')); }
    }
    stop();
    expect((await withSaveWorker({ PDFWorker: FreedEarly }, async (worker) => worker)).destroyed).toBe(true);
  });

  it('frees the worker when the editor closes, at once or as soon as its save is over', async () => {
    const idle = await used();
    stop();
    expect(idle.destroyed).toBe(true);
    stop = keepSaveWorker();
    const busy = await withSaveWorker(lib, async (worker) => {
      stop();
      expect(worker.destroyed).toBe(false);
      return worker;
    });
    expect(busy.destroyed).toBe(true);
  });
});
