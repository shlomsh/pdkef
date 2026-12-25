// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tintImageDataUrl } from './imageTint.js';

afterEach(() => vi.unstubAllGlobals());

describe('tintImageDataUrl', () => {
  it('rejects with a named error when the picture will not decode', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom loads no images, so neither load nor error ever fires
    vi.stubGlobal('Image', class { set src(_) { queueMicrotask(() => this.onerror(new Event('error'))); } });
    await expect(tintImageDataUrl('data:image/png;base64,x', '#ff0000')).rejects.toMatchObject({ name: 'EncodingError' });
  });
});
