// requestAnimationFrame for jsdom, driven by the real clock. jsdom 31.1 moved its own from setInterval to
// setTimeout, so a test faking only setTimeout froze it: the frame never ran, and the scheduler, still holding
// the dropped timer, ran none for the rest of the file. A test that fakes requestAnimationFrame itself still
// replaces this one. Imported by setup.js, before any test installs fake timers.

const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

const frames = new Map<number, FrameRequestCallback>();
let lastId = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function runFrame() {
  timer = null;
  const now = performance.now();
  // A callback that asks for another frame gets the next one, as in a browser.
  for (const id of [...frames.keys()]) {
    const callback = frames.get(id);
    if (!callback) continue; // cancelled by an earlier callback of this frame
    frames.delete(id);
    callback(now);
  }
}

export function requestAnimationFrame(callback: FrameRequestCallback): number {
  frames.set(++lastId, callback);
  timer ??= realSetTimeout(runFrame, 1000 / 60);
  return lastId;
}

export function cancelAnimationFrame(id: number): void {
  frames.delete(id);
}

/** Drops every pending frame, so none runs after the file's jsdom is gone. */
export function cancelAllAnimationFrames(): void {
  frames.clear();
  if (timer !== null) realClearTimeout(timer);
  timer = null;
}
