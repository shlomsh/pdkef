// Turns a drawn page into its JPEG off the main thread (PDK-249), so a save draws the next page meanwhile.
// Started by backgroundJpegs.ts, which hears `ready` once this browser has shown it can do the work.
export type JpegRequest = { id: number; pixels: ArrayBuffer; width: number; height: number; quality: number };
export type JpegReply = { ready: true } | { id: number; jpeg: ArrayBuffer | null };

const canvas = new OffscreenCanvas(1, 1);
// In memory, as the page was drawn: the encode reads it back.
const ctx = canvas.getContext('2d', { willReadFrequently: true });

const answer = (reply: JpegReply, transfer: Transferable[] = []) => self.postMessage(reply, { transfer });

self.onmessage = async ({ data: { id, pixels, width, height, quality } }: MessageEvent<JpegRequest>) => {
  try {
    canvas.width = width;
    canvas.height = height;
    ctx!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    const jpeg = await blob.arrayBuffer();
    answer({ id, jpeg }, [jpeg]);
  } catch {
    // expected: the main thread draws and encodes the page itself, and reports what fails there
    answer({ id, jpeg: null });
  }
};

if (ctx) void canvas.convertToBlob({ type: 'image/jpeg' }).then(() => answer({ ready: true })); // reason: a browser that cannot never says ready, and its pages are encoded as before
