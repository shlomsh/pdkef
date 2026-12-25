import { render } from 'preact';
import { act } from 'preact/test-utils';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';
import { unzipSync } from 'fflate';
import { isUpdateHeld } from '#lib/appUpdate/updateHolds.ts';
import { compressImageToTarget, photoTooLargeToDraw } from '../lib/compressImage.js';
import { waitUntil } from '../../../test/support/waitUntil.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { useImageBatch } from './useImageBatch.ts';

vi.mock('../lib/compressImage.js', { spy: true });

const photo = (name: string) => new File(['x'.repeat(1000)], name, { type: 'image/jpeg' });
const result = () => ({ blob: new Blob(['out'], { type: 'image/jpeg' }), metTarget: true, width: 10, height: 10, originalWidth: 20, originalHeight: 20 });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

type Api = ReturnType<typeof useImageBatch>;

function Harness({ apiRef }: { apiRef: { current: Api | null } }) {
  apiRef.current = useImageBatch();
  return null;
}

// The mocked compressor is promises only: one drained turn runs everything queued.
const flush = () => act(async () => { await drainPromises(); });

describe('useImageBatch', () => {
  let root: HTMLElement;
  let api: { current: Api | null };
  let createUrl: MockInstance<typeof URL.createObjectURL>;
  let revokeUrl: MockInstance<typeof URL.revokeObjectURL>;
  const urls = () => createUrl.mock.results.map((r) => r.value as string);
  beforeEach(() => {
    root = document.createElement('div');
    api = { current: null };
    // Spy-through: Node's real object URLs, only watched.
    createUrl = vi.spyOn(URL, 'createObjectURL');
    revokeUrl = vi.spyOn(URL, 'revokeObjectURL');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the real compressor decodes the photo with createImageBitmap or a blob: Image, which jsdom lacks.
    vi.mocked(compressImageToTarget).mockReset().mockImplementation(() => Promise.resolve(result()));
    act(() => render(<Harness apiRef={api} />, root));
  });
  afterEach(() => {
    act(() => render(null, root));
    createUrl.mockRestore();
    revokeUrl.mockRestore();
  });

  it('two photos make one call per file, in order, at the chosen target, every row met', async () => {
    const a = photo('a.jpg');
    const b = photo('b.jpg');
    act(() => api.current!.choose([a, b], 100));
    await waitUntil(() => expect(api.current!.phase).toBe('done'));
    const calls = vi.mocked(compressImageToTarget).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[0][0]).toBe(a);
    expect(calls[1][0]).toBe(b);
    expect(calls[0][1]).toEqual(expect.objectContaining({ targetKB: 100 }));
    expect(calls[1][1]).toEqual(expect.objectContaining({ targetKB: 100 }));
    expect(api.current!.state.rows.map((row) => row.metTarget)).toEqual([true, true]);
  });

  it('is ready with one zip of every photo, since a browser may hold back a second download', async () => {
    act(() => api.current!.choose([photo('a.jpg'), photo('a.jpg')], 50));
    await waitUntil(() => expect(api.current!.prepared.status).toBe('ready'));
    const { blob, url, parts } = api.current!.prepared;
    const names = parts!.map((part) => part.filename);
    expect(new Set(names).size).toBe(2);
    expect(Object.keys(unzipSync(new Uint8Array(await blob!.arrayBuffer())))).toEqual(names);
    expect(urls()).toContain(url);
    act(() => api.current!.setTarget(20, { immediate: true }));
    expect(api.current!.prepared.blob).toBeNull();
    await flush();
    expect(revokeUrl).toHaveBeenCalledWith(url);
  });

  it('a photo this browser could not redraw keeps its size on its row', async () => {
    const refused = new Error('blank canvas');
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: only a browser past its canvas limit fails this way.
    vi.mocked(compressImageToTarget).mockImplementationOnce(() => Promise.reject(refused));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the size is recorded by that same failure, inside the real compressor.
    vi.mocked(photoTooLargeToDraw).mockImplementationOnce((err) => (err === refused ? { width: 17000, height: 16000 } : null));
    act(() => api.current!.choose([photo('big.jpg'), photo('b.jpg')], 50));
    await waitUntil(() => expect(api.current!.phase).toBe('done'));
    expect(api.current!.state.rows.map((row) => row.tooLarge)).toEqual([{ width: 17000, height: 16000 }, null]);
  });

  it('a set where one photo worked saves that photo as it is', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the first photo's compress fails on purpose, and the real decode cannot run here.
    vi.mocked(compressImageToTarget).mockImplementationOnce(() => Promise.reject(new Error('broken photo')));
    act(() => api.current!.choose([photo('a.jpg'), photo('b.jpg')], 50));
    await waitUntil(() => expect(api.current!.prepared.status).toBe('ready'));
    expect(api.current!.prepared.blob).toBe(api.current!.prepared.parts![0].blob);
  });

  it('a zip that could not be made is a failed set, and trying again makes it', async () => {
    const unreadable = Object.assign(result().blob, { arrayBuffer: () => Promise.reject(new Error('unreadable')) });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: one result's bytes cannot be read back, which no real photo does on demand.
    vi.mocked(compressImageToTarget).mockImplementationOnce(() => Promise.resolve({ ...result(), blob: unreadable }));
    act(() => api.current!.choose([photo('a.jpg'), photo('b.jpg')], 50));
    await waitUntil(() => expect(api.current!.prepared.status).toBe('error'));
    expect(api.current!.prepared.blob).toBeNull();
    act(() => api.current!.retry());
    await waitUntil(() => expect(api.current!.prepared.status).toBe('ready'));
    expect(api.current!.prepared.blob?.type).toBe('application/zip');
  });

  it('holds an app update while a set is open, and lets go when it closes', async () => {
    expect(isUpdateHeld()).toBe(false);
    act(() => api.current!.choose([photo('a.jpg'), photo('b.jpg')], 50));
    await waitUntil(() => expect(api.current!.summary.allFinished).toBe(true));
    expect(isUpdateHeld()).toBe(true);
    act(() => api.current!.clear());
    await flush();
    expect(isUpdateHeld()).toBe(false);
  });

  it('lands nothing and starts nothing once the island is gone', async () => {
    const first = deferred<ReturnType<typeof result>>();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the first photo's compress is held until the test lets it finish, and the real decode cannot run here.
    vi.mocked(compressImageToTarget).mockImplementationOnce(() => first.promise);
    act(() => api.current!.choose([photo('a.jpg'), photo('b.jpg')], 50));
    await flush();
    expect(compressImageToTarget).toHaveBeenCalledTimes(1);
    act(() => render(null, root));
    await act(async () => { first.resolve(result()); });
    await flush();
    expect(compressImageToTarget).toHaveBeenCalledTimes(1);
    expect(isUpdateHeld()).toBe(false);
  });

  it('keeps a result URL while its result is shown, and revokes it once a new target replaces the result', async () => {
    act(() => api.current!.choose([photo('a.jpg')], 50));
    await waitUntil(() => expect(api.current!.prepared.parts).not.toBeNull());
    const part = api.current!.prepared.parts![0];
    expect(part.url).toBe(urls()[0]);
    await flush();
    expect(revokeUrl).not.toHaveBeenCalled();
    act(() => api.current!.setTarget(20, { immediate: true }));
    await waitUntil(() => expect(api.current!.prepared.parts).not.toBeNull());
    expect(revokeUrl).toHaveBeenCalledWith(urls()[0]);
    expect(api.current!.prepared.parts![0].url).toBe(urls()[1]);
  });
});
