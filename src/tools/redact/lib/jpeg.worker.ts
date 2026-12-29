// Turns a drawn page into its JPEG off the main thread (PDK-249), so a save draws the next page meanwhile.
// Started by backgroundJpegs.ts, which hears `ready` once this browser has shown it can do the work.
export type JpegRequest = { id: number; pixels: ArrayBuffer; width: number; height: number; quality: number };
export type JpegReply = { ready: true } | { id: number; jpeg: ArrayBuffer } | { id: number; jpeg: null; error: string };

const canvas = new OffscreenCanvas(1, 1);
// In memory, as the page was drawn: the encode reads it back.
const ctx = canvas.getContext('2d', { willReadFrequently: true });

const answer = (reply: JpegReply, transfer: Transferable[] = []) => self.postMessage(reply, { transfer });

async function encode({ id, pixels, width, height, quality }: JpegRequest): Promise<void> {
  try {
    canvas.width = width;
    canvas.height = height;
    ctx!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    const jpeg = await blob.arrayBuffer();
    answer({ id, jpeg }, [jpeg]);
  } catch (error) {
    // expected: the main thread reports it, then draws and encodes the page itself
    answer({ id, jpeg: null, error: (error as Error | null)?.name ?? 'unknown' });
  }
}

// One page at a time: they share the canvas, and a page must never end up in another's picture.
let last = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<JpegRequest>) => { last = last.then(() => encode(data)); };

if (ctx) void canvas.convertToBlob({ type: 'image/jpeg' }).then(() => answer({ ready: true })); // reason: a browser that cannot never says ready, and its pages are encoded as before
