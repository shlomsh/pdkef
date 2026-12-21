import { afterEach, describe, expect, it, vi } from 'vitest';
import { sourceIdForBytes, sourceIdForFiles } from './draftSourceId.ts';
import './sha256.ts';

const EMPTY_SHA256 = 'sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

describe('sourceIdForBytes', () => {
  it('addresses an ArrayBuffer by its SHA-256 digest', async () => {
    expect(await sourceIdForBytes(new ArrayBuffer(0))).toBe(EMPTY_SHA256);
  });

  it('hashes one buffer once, however many autosaves ask', async () => {
    const spy = vi.spyOn(globalThis.crypto.subtle, 'digest');
    const buffer = new Uint8Array([9, 8, 7]).buffer;
    const first = await sourceIdForBytes(buffer);
    expect(await sourceIdForBytes(buffer)).toBe(first);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await sourceIdForBytes(new Uint8Array([9, 8, 7]).buffer)).toBe(first);
    spy.mockRestore();
  });

  it('returns null for anything that is not an ArrayBuffer', async () => {
    expect(await sourceIdForBytes(new Uint8Array(4))).toBeNull();
    expect(await sourceIdForBytes(undefined)).toBeNull();
  });
});

describe('sourceIdForFiles', () => {
  const a = { fileBytes: new Uint8Array([1]).buffer };
  const b = { fileBytes: new Uint8Array([2]).buffer };

  it('is stable for the same ordered files and sensitive to order', async () => {
    const ab = await sourceIdForFiles([a, b]);
    expect(ab).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(await sourceIdForFiles([a, b])).toBe(ab);
    expect(await sourceIdForFiles([b, a])).not.toBe(ab);
  });

  it('returns null when any file has no addressable bytes', async () => {
    expect(await sourceIdForFiles([a, { fileBytes: 'nope' }])).toBeNull();
    expect(await sourceIdForFiles([null])).toBeNull();
  });
});

describe('without Web Crypto (a page that is not a secure context)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const bytes = new Uint8Array([1, 2, 3, 250]).buffer;
  const files = [{ fileBytes: new Uint8Array([1]).buffer }, { fileBytes: new Uint8Array([2]).buffer }];

  it('sourceIdForBytes returns the same id as with subtle present', async () => {
    const withSubtle = await sourceIdForBytes(bytes);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: vitest always has Web Crypto
    vi.stubGlobal('crypto', { subtle: undefined });
    // A copy: ids are remembered per buffer, so the same buffer would not be hashed again.
    expect(await sourceIdForBytes(bytes.slice(0))).toBe(withSubtle);
    expect(withSubtle).toBe('sha256:bacdef9c76b37eb70caaf81ea41ecddd56d625b72e453de5eabbd59745279847');
    expect(withSubtle).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('sourceIdForFiles returns the same id as with subtle present', async () => {
    const withSubtle = await sourceIdForFiles(files);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: vitest always has Web Crypto
    vi.stubGlobal('crypto', { subtle: undefined });
    expect(await sourceIdForFiles(files)).toBe(withSubtle);
    expect(withSubtle).toBe('sha256:760e858f118b1efb08c6d8545eb8da2cba7c6024d2f5ae8a80e046dd1312de5b');
    expect(withSubtle).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});
