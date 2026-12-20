// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../../test/support/realPdfjs.ts';
import { previewWorker, releasePreviewWorker } from './previewWorker.ts';

afterEach(() => releasePreviewWorker());

describe('previewWorker', () => {
  it('hands every caller, even simultaneous ones, the same worker', async () => {
    const [a, b, c] = await Promise.all([previewWorker(), previewWorker(), previewWorker()]);
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(await previewWorker()).toBe(a);
  });

  it('destroys the worker on release and makes a new live one after', async () => {
    const before = await previewWorker();
    releasePreviewWorker();
    await vi.waitFor(() => expect(before.destroyed).toBe(true));
    const after = await previewWorker();
    expect(after).not.toBe(before);
    expect(after.destroyed).toBe(false);
  });

  it('replaces a worker that was destroyed elsewhere', async () => {
    const before = await previewWorker();
    await before.destroy();
    expect(await previewWorker()).not.toBe(before);
  });
});
