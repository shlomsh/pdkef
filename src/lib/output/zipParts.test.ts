import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { zipParts } from './zipParts.ts';

const part = (filename: string, text: string) => ({ filename, blob: new Blob([text]) });
const unpack = async (zip: Blob) => Object.entries(unzipSync(new Uint8Array(await zip.arrayBuffer())))
  .map(([name, bytes]) => [name, strFromU8(bytes)]);

describe('zipParts', () => {
  it('holds every file, in order, with its own bytes', async () => {
    const zip = await zipParts([part('a-page-1.png', 'one'), part('a-page-2.png', 'two'), part('a-page-10.png', 'ten')]);
    expect(zip.type).toBe('application/zip');
    expect(await unpack(zip)).toEqual([['a-page-1.png', 'one'], ['a-page-2.png', 'two'], ['a-page-10.png', 'ten']]);
  });

  it('stores the right checksum, which an unzipper checks and unzipSync does not', async () => {
    // CRC-32's published check value: the digits 1 to 9 give 0xcbf43926.
    const bytes = await (await zipParts([part('a.txt', '123456789')])).arrayBuffer();
    const view = new DataView(bytes);
    const directory = view.getUint32(bytes.byteLength - 22 + 16, true);
    expect(view.getUint32(14, true)).toBe(0xcbf43926);
    expect(view.getUint32(directory + 16, true)).toBe(0xcbf43926);
  });

  it('keeps a Hebrew file name', async () => {
    expect(await unpack(await zipParts([part('דרכונים-page-1.png', 'x')]))).toEqual([['דרכונים-page-1.png', 'x']]);
  });

  it('stops when the build is superseded', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(zipParts([part('a.png', 'x')], controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});
