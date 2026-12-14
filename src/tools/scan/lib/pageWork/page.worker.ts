// Inspects and processes Scan's pages off the main thread (SCAN-21), so the live camera and the page stay
// smooth while a 12 MP photo is decoded, measured, flattened and encoded. Started by offThread.ts.
import { answer } from './pageAnswer.ts';
import { HEARTBEAT_MS, type PageHeartbeat, type PageRequest } from './protocol.ts';

let running = 0;
let beat: ReturnType<typeof setInterval> | undefined;

// While any job runs, the main thread hears from the worker every few seconds (PDK-147), so it can tell slow
// from stuck. The timer fires between the job's awaits; a single synchronous stretch longer than the main
// thread's silence limit cannot speak from inside it.
self.onmessage = async (e: MessageEvent<PageRequest>) => {
  running += 1;
  if (running === 1) beat = setInterval(() => self.postMessage({ alive: true } satisfies PageHeartbeat), HEARTBEAT_MS);
  try {
    self.postMessage(await answer(e.data));
  } finally {
    running -= 1;
    if (running === 0) clearInterval(beat);
  }
};
