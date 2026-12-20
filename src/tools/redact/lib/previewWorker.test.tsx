// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import '../../../test/support/realPdfjs.ts';
import { previewWorker } from './previewWorker.ts';

describe('previewWorker', () => {
  it('hands every caller, even simultaneous ones, the same worker', async () => {
    const shared = previewWorker();
    const [a, b, c] = await Promise.all([shared.get(), shared.get(), shared.get()]);
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(await shared.get()).toBe(a);
    shared.release();
  });

  it('destroys the worker on release and makes a new live one after', async () => {
    const shared = previewWorker();
    const before = await shared.get();
    shared.release();
    await vi.waitFor(() => expect(before.destroyed).toBe(true));
    const after = await shared.get();
    expect(after).not.toBe(before);
    expect(after.destroyed).toBe(false);
    shared.release();
  });

  it('once closed, frees its worker and makes no new one for a build still running', async () => {
    const shared = previewWorker();
    const before = await shared.get();
    shared.close();
    await vi.waitFor(() => expect(before.destroyed).toBe(true));
    await expect(shared.get()).rejects.toThrow('closed');
  });

  it('gives each owner its own worker', async () => {
    const one = previewWorker();
    const two = previewWorker();
    expect(await one.get()).not.toBe(await two.get());
    one.release();
    two.release();
  });
});
