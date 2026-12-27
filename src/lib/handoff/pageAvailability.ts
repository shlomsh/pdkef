/**
 * Whether a tool page can be opened from here, asked before a button leaves the page a person is working on.
 * `navigator.onLine` alone is not enough: it stays true on dead Wi-Fi, and a tool never opened on this
 * device has no saved copy, so leaving would end on the browser's error page.
 */
const KEEP_PAGE_MESSAGE = 'pdkef:keep-page';

type Worker = { postMessage(message: unknown, transfer: Transferable[]): void };

export interface AvailabilityEnv {
  /** The active service worker, or null where none is registered. */
  worker: () => Promise<Worker | null>;
  online: () => boolean;
  /** Whether any cache holds the page: the only thing to go on beside a worker that does not answer. */
  held: (path: string) => Promise<boolean>;
  /** Whether the server answers for the page right now. */
  reachable: (path: string) => Promise<boolean>;
  timeouts: { ask: number; save: number };
}

/**
 * Whether the server is there for `path`: any answer counts, a refusal included. So does none in time, since a slow
 * connection would have opened the page; only a request that fails says the page cannot be reached.
 * @testSeam
 */
export async function answers(path: string, timeout: number): Promise<boolean> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeout);
  try {
    // HEAD: the worker answers only GET, so this reaches the network and downloads no page.
    await fetch(path, { method: 'HEAD', cache: 'no-store', signal: abort.signal });
    return true;
  } catch {
    return abort.signal.aborted; // expected: no network, unless it was only too slow to say
  } finally {
    clearTimeout(timer);
  }
}

const thisDevice: AvailabilityEnv = {
  worker: async () => {
    try {
      return (await globalThis.navigator?.serviceWorker?.getRegistration())?.active ?? null;
    } catch {
      return null; // expected: blocked storage refuses the registration; the browser's own flag is what is left
    }
  },
  online: () => globalThis.navigator?.onLine !== false,
  held: async (path) => !!(await globalThis.caches?.match(path)),
  reachable: (path) => answers(path, 4000),
  timeouts: { ask: 1500, save: 20_000 },
};

/** The worker's answer, or null when it does not answer in time (a build from before this message). */
function ask(worker: Worker, path: string, save: boolean, timeout: number): Promise<{ saved: boolean } | null> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const done = (answer: { saved: boolean } | null) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(answer);
    };
    const timer = setTimeout(() => done(null), timeout);
    channel.port1.onmessage = (event) => done(event.data);
    worker.postMessage({ type: KEEP_PAGE_MESSAGE, path, save }, [channel.port2]);
  });
}

/**
 * True when `path` will load: it is saved on the device, or the server answers. With `save`, an online
 * device first saves the whole page, so it loads even if the connection drops on the way there. A page
 * that cannot be saved (a newer release has shipped) still opens from the server.
 */
export async function canOpenPage(path: string, { save }: { save: boolean }, env: AvailabilityEnv = thisDevice): Promise<boolean> {
  try {
    return await check(path, save, env);
  } catch {
    return env.online(); // expected: a worker or cache that cannot be asked leaves the browser's own flag
  }
}

async function check(path: string, save: boolean, env: AvailabilityEnv): Promise<boolean> {
  const worker = await env.worker();
  if (!worker) return env.online();
  const now = await ask(worker, path, false, env.timeouts.ask);
  if (now?.saved || (!now && await env.held(path))) return true;
  if (!env.online()) return false;
  if (save && now && (await ask(worker, path, true, env.timeouts.save))?.saved) return true;
  return env.reachable(path);
}
