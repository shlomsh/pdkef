import { dropCause } from '#lib/telemetry/errorReport.ts';
import { drawnPagesBudget } from './pageBudget.ts';

/**
 * PDK-165: the most memory drawn pages may take on this device. It starts from the device's own memory (pageBudget.ts), is
 * halved at each sign of trouble, and is remembered in this browser, so the next visit starts from what worked.
 */

/** It is never lowered past this: about three pages at their sharpest. Pages on screen are drawn whatever the limit is. @testSeam */
export const LOWEST_LIMIT_BYTES = 128 * 1024 ** 2;

/** Trouble may come from something else running that day, so after this long without any, the device starts fresh. */
const REMEMBERED_MS = 28 * 24 * 60 * 60 * 1000;

/** The tools that keep a window of drawn pages. Each remembers its own limit. */
export type PageWindowTool = 'redact' | 'highlight';

/** The tool as the names of its errors start. */
export const ERROR_PREFIX = { redact: 'Redact', highlight: 'Highlight' } as const satisfies Record<PageWindowTool, string>;

/** The report area each tool's errors are told under. */
export const REPORT_AREA = { redact: 'redact', highlight: 'pdf_render' } as const satisfies Record<PageWindowTool, string>;

const keyOf = (tool: PageWindowTool) => `pdf-toolkit:${tool}-page-limit:v1`;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** localStorage can throw on access itself; here that happens inside the caller's own try. */
const browserStore: Store = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
};

/** `handheld`: a phone or tablet, which starts lower where the browser does not say its memory. */
export function readPageLimit(tool: PageWindowTool, memoryGb: number | undefined, store: Store = browserStore, now = Date.now(), handheld = false): number {
  const start = drawnPagesBudget(memoryGb, handheld);
  try {
    const { limit, at } = JSON.parse(store.getItem(keyOf(tool)) ?? '{}') ?? {};
    const learned = typeof limit === 'number' && limit > 0 && typeof at === 'number' && now - at < REMEMBERED_MS;
    return learned ? Math.min(start, limit) : start;
  } catch {
    // expected: blocked storage or a value that will not parse, so the device's own starting limit
    return start;
  }
}

/** Halves the limit and remembers it. Returns the new one. */
export function lowerPageLimit(memoryGb: number | undefined, { tool, store = browserStore, now = Date.now(), handheld = false, current = readPageLimit(tool, memoryGb, store, now, handheld) }: {
  tool: PageWindowTool;
  store?: Store;
  now?: number;
  handheld?: boolean;
  /** The limit in use, where storage could not keep it. */
  current?: number;
}): number {
  const limit = Math.min(current, Math.max(LOWEST_LIMIT_BYTES, current / 2));
  try {
    store.setItem(keyOf(tool), JSON.stringify({ limit, at: now }));
  } catch {
    // expected: blocked or full storage, so it holds for this visit only
  }
  return limit;
}

const STALLED = new Set(['PageCanvasRefused', 'RedactPagesStalled', 'HighlightPagesStalled', 'RedactExportStalled', 'DraftStoreTransactionStalled']);

/** Whether a failure says the device is short of room or could not keep up, and not that the file or the connection is at fault. */
export function isDeviceTrouble(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (STALLED.has(error.name) || dropCause(error) === 'memory') return true;
  if (error.name === 'PdfOpenTimedOut') return (error as { facts?: { received?: unknown } }).facts?.received === true;
  return error.cause !== undefined && isDeviceTrouble(error.cause);
}
