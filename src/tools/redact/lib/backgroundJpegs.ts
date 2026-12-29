import { CodeError, DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { isJpeg } from '#editor/adapters/pdf/rasterPage.js';
import type { JpegReply, JpegRequest } from './jpeg.worker.ts';

/** Pages handed over and not yet answered. Two keep the worker busy; each holds a page's pixels, 12 MB for an A4. */
const AT_ONCE = 2;
/** A larger page (past Legal size) is encoded on the main thread: phones have no room for more copies of it. */
const MAX_PIXELS = 4_000_000;
const LIMIT_MS = 15_000;

class RedactJpegTimedOut extends DocumentError {
  declare readonly limitMs: number;

  constructor(width: number, height: number) {
    super('RedactJpegTimedOut', 'the background JPEG of a page took too long', { bytes: 'unknown', pages: 'unknown', canvas_w: width, canvas_h: height }, { limitMs: LIMIT_MS });
  }
}

class RedactJpegWorkerFailed extends CodeError {
  constructor(cause: string, answer: string, died?: Error) {
    super('RedactJpegWorkerFailed', 'the JPEG worker failed, and the save goes on without it', { asset: 'worker', cause, answer }, died ? { cause: died } : {});
  }
}

export type BackgroundJpegs = {
  /** Waits for a free place, then says whether a page of this size may be handed over now. Never rejects. */
  takes(width: number, height: number): Promise<boolean>;
  /** The page's JPEG, or null when it did not come: that page is then drawn and encoded again as without a worker. */
  encode(pixels: ImageData, quality: number): Promise<Uint8Array | null>;
  close(): void;
};

/** One save's JPEG worker, or null where the browser has none. Until the worker is ready, and after any failure, it takes no page. */
export function backgroundJpegs(): BackgroundJpegs | null {
  if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./jpeg.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    // expected: a browser that cannot start a module worker encodes on the main thread
    return null;
  }
  let ready = false;
  const waiting = new Map<number, (jpeg: Uint8Array | null) => void>();
  let latest = 0;
  const close = () => {
    ready = false;
    worker.terminate();
    for (const settle of waiting.values()) settle(null);
    waiting.clear();
  };
  const fail = (cause: string, answer: string, died?: Error) => {
    reportError('redact', new RedactJpegWorkerFailed(cause, answer, died), 'jpeg_worker');
    close();
  };
  worker.onmessage = ({ data }: MessageEvent<JpegReply>) => {
    if ('ready' in data) { ready = true; return; }
    if (data.jpeg === null) { fail('encode', data.error); return; }
    const jpeg = new Uint8Array(data.jpeg);
    if (isJpeg(jpeg)) waiting.get(data.id)?.(jpeg);
    else fail('encode', 'not_a_jpeg');
  };
  worker.onerror = (event) => {
    event.preventDefault();
    fail(ready ? 'crashed' : 'not_loaded', 'none', new Error(event.message || 'the worker script did not run'));
  };
  const pending = new Set<Promise<unknown>>();
  return {
    async takes(width, height) {
      if (!ready || width * height > MAX_PIXELS) return false;
      while (pending.size >= AT_ONCE) await Promise.race(pending);
      return ready;
    },
    encode({ data, width, height }, quality) {
      if (!ready) return Promise.resolve(null);
      const id = latest += 1;
      const reply = new Promise<Uint8Array | null>((resolve) => { waiting.set(id, resolve); });
      const request: JpegRequest = { id, pixels: data.buffer as ArrayBuffer, width, height, quality };
      worker.postMessage(request, [request.pixels]);
      const settled = withDeadline(reply, new RedactJpegTimedOut(width, height), 'redact', 'deadline_redact_jpeg').catch(() => {
        // expected: the deadline has reported it; this page and every later one are encoded as before
        close();
        return null;
      }).finally(() => {
        waiting.delete(id);
        pending.delete(settled);
      });
      pending.add(settled);
      return settled;
    },
    close,
  };
}
