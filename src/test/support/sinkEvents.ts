/**
 * Error reports and drops (PDK-147), usage and maintenance events (PDK-150) go to the analytics sink only, so a harness
 * reads them from the sink's captures: an `error_dropped` count for a drop, a `$exception` for a report. Frames travel reversed and
 * as URLs; this turns them back into the strings a report carries, so a test asserts on the same fields as before.
 */

export const SINK_HOST = 'https://sink.test';
export const SINK_URL = `${SINK_HOST}/i/v0/e/`;
/** A beacon's address without its query: the sink adds when it sent (`?_=`), which no test can know beforehand. */
export const addressOf = (url: string) => url.split('?')[0]!;

export interface SinkCapture {
  event: string;
  properties: Record<string, unknown>;
}

interface Frame { filename: string; lineno: number; colno: number }

const isCapture = (payload: unknown): payload is SinkCapture =>
  typeof payload === 'object' && payload !== null && typeof (payload as { event?: unknown }).event === 'string';

export const sinkCaptures = (payloads: unknown[], event?: string): SinkCapture[] =>
  payloads.flatMap((payload) => (payload as { batch?: unknown[] } | null)?.batch ?? [payload]).filter(isCapture).filter((capture) => event === undefined || capture.event === event);

/** What the sink adds to every event (`toCapture`): `$` keys and the client buckets. */
const ADDED = new Set(['device', 'browser', 'os', 'ref']);

/** The usage and maintenance events the captures carry, as the tool sent them: errors and what the sink adds left out. */
export const eventsFrom = (payloads: unknown[]): { name: string; properties: Record<string, unknown> }[] =>
  sinkCaptures(payloads)
    .filter(({ event }) => event !== '$exception' && !event.startsWith('error_'))
    .map(({ event, properties }) => ({
      name: event,
      properties: Object.fromEntries(Object.entries(properties).filter(([key]) => !key.startsWith('$') && !ADDED.has(key))),
    }));

const frameText = ({ filename, lineno, colno }: Frame) => `${filename.replace(/^https?:\/\/[^/]+\/(?:_astro\/)?/, '')}:${lineno}:${colno}`;

/** The reports and drop records the captures carry: `$exception` events as reports, `error_dropped` counts as drops. */
export function reportsFrom(payloads: unknown[]): Record<string, unknown>[] {
  return sinkCaptures(payloads).flatMap(({ event, properties }): Record<string, unknown>[] => {
    if (event === 'error_dropped') {
      const { error, ...rest } = properties;
      return [{ kind: 'dropped', ...rest, ...(error ? { name: error } : {}) }];
    }
    if (event !== '$exception') return [];
    const [first] = properties.$exception_list as { type: string; value: string; stacktrace: { frames: Frame[] } }[];
    const { $exception_list: _list, $exception_level: _level, $exception_release: _release, ...rest } = properties;
    return [{ ...rest, name: first.type, message: first.value, stack: [...first.stacktrace.frames].reverse().map(frameText) }];
  });
}
