/**
 * The browser side of anonymous error reports (DEBT-17, DEBT-27). The schema,
 * and why it holds only positions, identifiers, flags and a bucket, is
 * `errorReportSchema.ts`.
 */

import { errorName, stackFrames } from './errorIdentity.ts';
import { scrubMessage } from './errorMessage.ts';
import {
  DROP_NAMES,
  ERROR_REPORT_PATH,
  IGNORED_NAMES,
  dropRecordField,
  pageAge,
  parseDropRecord,
  parseErrorReport,
  type ErrorArea,
  type DropCause,
  type DropRecord,
  type DropType,
  type ErrorReport,
  type OpenFacts,
  type PageContext,
  MAX_BEFORE,
  MAX_FRAMES,
  MAX_REPORT_BYTES,
} from './errorReportSchema.ts';

export * from './errorReportSchema.ts';
import { recentActions } from './actionTrail.ts';
import { recentSteps } from './stepDiary.ts';
import { sendToSink } from './analyticsSink.ts';
import { chunkIdsByFile, toExceptionEvent, type ExceptionCause } from './exceptionEvent.ts';
import { chunkFileName } from './chunkFileName.ts';
import { failedChunk, readChunkTimings, type ChunkTiming } from './chunkTiming.ts';
import { CodeError, diagnosisOf, type Reportable } from './diagnosedError.ts';
import { pageFacts } from './pageFacts.ts';
import { noteEvent, timeline } from './timeline.ts';
import { parseBuildCommit } from './pagePerformance.ts';

/** @testSeam */
export const IGNORED_ERROR_NAMES: ReadonlySet<string> = new Set<string>(IGNORED_NAMES);

/**
 * pdf-lib's encrypted-file error. Matched by message as well as name because
 * the production bundle minifies the class name (it arrived as `fm`).
 */
export function isPdfLibEncryptedError(error: Error): boolean {
  return error.name === 'EncryptedPDFError' || error.message.includes('`PDFDocument.load` is encrypted');
}

/**
 * The report for this error, or null when it should not travel: an ignored
 * name, or no frame inside our own built output (an extension's error, or a
 * dev build). A browser gives many of its own errors no stack at all (a file read, a decode, the on-device store):
 * then `caller`, the frames of the code that reported it, stands in. Pure: the page facts come in as `context`.
 * @testSeam
 */
export function toErrorReport(
  area: ErrorArea,
  error: unknown,
  step: string,
  context: PageContext,
  caller: readonly string[] = [],
): ErrorReport | null {
  if (!(error instanceof Error)) return null;
  const name = errorName(error);
  if (IGNORED_ERROR_NAMES.has(name) || isPdfLibEncryptedError(error)) return null;
  // An error of ours around a caught one (PDK-162) is made in the catch: the original's frames say where it broke.
  const inner = diagnosisOf(error) && error.cause instanceof Error ? stackFrames(error.cause, MAX_FRAMES) : [];
  const own = inner.length ? inner : stackFrames(error, MAX_FRAMES);
  const stack = own.length || !callerMaySpeak(area, error) ? own : [...caller];
  if (stack.length === 0) return null;
  return fitReport({ area, name, stack, step, ...context, ...messageAndChain(error) });
}

/** An uncaught error without a frame of ours is some injected script's, not ours to report; only the browser's own, which carries no stack at all, may borrow our frames. */
const callerMaySpeak = (area: ErrorArea, error: Error) =>
  area !== 'uncaught' || (!error.stack && typeof DOMException !== 'undefined' && error instanceof DOMException);

/** Where the frames came from: the throw itself, the error under ours, or, for an error with none, the code that reported it. */
export type StackFrom = 'throw' | 'cause' | 'reporter';
const stackFrom = (error: Error): StackFrom =>
  diagnosisOf(error) && error.cause instanceof Error && stackFrames(error.cause, 1).length ? 'cause' : stackFrames(error, 1).length ? 'throw' : 'reporter';

const MAX_CHAIN_LEVELS = 3;

/** The scrubbed message and the `cause` chain, each only when present. A throwing getter yields less, never an exception. */
function messageAndChain(error: Error): { message?: string; chain?: string[] } {
  const out: { message?: string; chain?: string[] } = {};
  try {
    const message = scrubMessage(error.message);
    if (message) out.message = message;
    const chain: string[] = [];
    let level: unknown = error.cause;
    while (chain.length < MAX_CHAIN_LEVELS && level instanceof Error) {
      const text = scrubMessage(level.message);
      chain.push(text ? `${errorName(level)}: ${text}` : errorName(level));
      level = level.cause;
    }
    if (chain.length) out.chain = chain;
  } catch {
    // expected: a throwing getter costs the message or the rest of the chain, never the report
  }
  return out;
}

const byteLength = (value: object) => new TextEncoder().encode(JSON.stringify(value)).length;

/** Parses the candidate, shedding the newest fields until it fits the endpoint's limit: chain, then trailing frames (never the first), then message. */
function fitReport(candidate: Record<string, unknown> & { stack: string[] }): ErrorReport | null {
  let { chain, message, stack } = candidate as { chain?: string[]; message?: string; stack: string[] };
  const build = () => {
    const { chain: _c, message: _m, ...rest } = candidate;
    return { ...rest, stack, ...(message ? { message } : {}), ...(chain ? { chain } : {}) };
  };
  while (byteLength(build()) > MAX_REPORT_BYTES) {
    if (chain) chain = undefined;
    else if (stack.length > 1) stack = stack.slice(0, -1);
    else if (message) message = undefined;
    else break;
  }
  return parseErrorReport(build());
}

const safeName = (name?: string) => name && (/^[A-Za-z][A-Za-z0-9]{0,63}$/.test(name) ? name : 'other');
// An absent value is left out when the count is serialised, so one shape serves both counts.
const toCount = (name: string, r: { area: string; step: string; reason?: string; type?: string; name?: string; build?: string; cause?: string; chunk?: string }) => ({
  name,
  properties: { area: r.area, step: r.step, reason: r.reason, type: r.type, error: safeName(r.name), build: r.build, cause: r.cause, chunk: r.chunk },
});

/**
 * The count the analytics host gets for an accepted error report: area, step, a safe type name and build,
 * never the stack or any text (MEM-45). Pure.
 * @testSeam
 */
export const toErrorCount = (report: ErrorReport) => toCount('error_reported', report);

/**
 * The count for an accepted drop record: area, step, reason, what was thrown (its closed `type`), a safe type name when it has one, and build. Pure.
 * @testSeam
 */
export const toDropCount = (record: DropRecord) => toCount('error_dropped', record);

const DROP_NAME_SET: ReadonlySet<string> = new Set(DROP_NAMES);

/** What was thrown, coarsely: the built-in class (most specific first), `custom` for any other subclass. */
function dropType(error: unknown): DropType {
  if (!(error instanceof Error)) return error === null ? 'null' : (typeof error as DropType);
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) return 'DOMException';
  const builtIns: [string, ErrorConstructor][] = [
    ['TypeError', TypeError], ['RangeError', RangeError], ['ReferenceError', ReferenceError],
    ['SyntaxError', SyntaxError], ['URIError', URIError], ['EvalError', EvalError],
  ];
  for (const [type, ctor] of builtIns) if (error instanceof ctor) return type as DropType;
  if (typeof AggregateError !== 'undefined' && error instanceof AggregateError) return 'AggregateError';
  return error.constructor === Error ? 'Error' : 'custom';
}

// Each browser's own wording, matched on the device so only the category travels (DEBT-57).
const CAUSE_PATTERNS: [DropCause, RegExp][] = [
  // Safari, Chromium, Firefox: a dynamically imported chunk that did not load or parse. Vite's own
  // preload helper says "Unable to preload CSS" when the chunk's stylesheet is the part that is gone.
  ['module_load', /importing a module script failed|failed to fetch dynamically imported module|error loading dynamically imported module|unable to preload css/i],
  ['network', /^load failed$|failed to fetch|networkerror when attempting to fetch|network connection was lost/i],
  ['file_read', /could not be read|i\/o read operation failed/i],
  ['memory', /allocation failed|out of memory/i],
  // A script that arrived but would not parse (SyntaxError only): markup served as code, or a cut-off file.
  ['parse_html', /^(?:unexpected token '<'|expected expression, got '<')/i],
  ['parse_truncated', /unexpected end of input|unexpected end of script|unexpected eof/i],
];

/** What an Error's message says happened, as one of `DROP_CAUSES`; undefined for a thrown non-Error. Pure. */
export function dropCause(error: unknown): DropCause | undefined {
  if (!(error instanceof Error)) return undefined;
  const message = String(error.message);
  for (const [cause, pattern] of CAUSE_PATTERNS) if (pattern.test(message) && (!cause.startsWith('parse_') || error.name === 'SyntaxError')) return cause;
  if (error.name === 'SyntaxError') return 'parse_other';
  return error.name === 'NotReadableError' ? 'file_read' : 'other';
}

/**
 * The drop record for an error `toErrorReport` returned null for (DEBT-44), so a counted failure
 * always leaves a trace. Mirrors `toErrorReport`'s order to name the reason. Pure; null when the
 * schema refuses it, so the browser never sends what the endpoint would refuse.
 * @testSeam
 */
export function toDropRecord(area: ErrorArea, error: unknown, step: string, build?: string, timing?: readonly ChunkTiming[]): DropRecord | null {
  let reason: DropRecord['reason'] = 'invalid';
  let name: string | undefined;
  const cause = dropCause(error);
  const chunk = area === 'chunk_load' ? (chunkFileName(error) ?? (timing ? failedChunk(timing) : undefined)) : undefined;
  if (!(error instanceof Error)) reason = 'non_error';
  else {
    name = errorName(error);
    if (IGNORED_ERROR_NAMES.has(name)) reason = 'ignored';
    else if (isPdfLibEncryptedError(error)) {
      reason = 'encrypted';
      name = 'EncryptedPDFError'; // the real name is minified
    } else if (stackFrames(error, MAX_FRAMES).length === 0) reason = 'no_frame';
  }
  return parseDropRecord({
    kind: 'dropped',
    area,
    step,
    reason,
    type: dropType(error),
    ...(name !== undefined && (DROP_NAME_SET.has(name) || diagnosisOf(error)) ? { name } : {}),
    ...(build ? { build } : {}),
    ...(cause ? { cause } : {}),
    ...(chunk ? { chunk } : {}),
  });
}

/**
 * The page facts, read at report time. Never throws; any fact it cannot read
 * falls back to the plainest value (`/`, false, false, no actions).
 * @testSeam
 */
export function readPageContext(): PageContext {
  // One fact per guard: a browser missing one API keeps the other three.
  const path = safely(() => location.pathname, '/');
  const build = readBuildCommit();
  const diary = safely(() => recentSteps(), '');
  const before = safely(() => earlierFailures(), []);
  return {
    // Same shape as the schema's TOOL; a path outside it must not kill the report.
    tool: /^\/(?:[a-z0-9-]{1,40}\/){0,3}$/.test(path) ? path : '/',
    installed: safely(() => matchMedia('(display-mode: standalone)').matches === true, false),
    sw: safely(() => Boolean(navigator.serviceWorker?.controller), false),
    age: safely(() => pageAge(performance.now()), 'under_10s' as const),
    actions: safely(() => recentActions(), []),
    ...(build ? { build } : {}),
    ...(readTranslated() ? { translated: true } : {}),
    ...(diary ? { diary } : {}),
    ...(before.length ? { before } : {}),
  };
}

// The page's last few failures (PDK-170): a preview that could not read a file was the first sign of Merge's report
// half a minute later, and nothing tied the two. Name and step only, as `Name@step`, with when.
const earlier: [number, string][] = [];
const BEFORE_MS = 600_000;

/** Every failure handed to `reportError` but a cancellation, an encrypted PDF or another's window error, sent or not, so the next report can name it. */
function noteEarlier(area: ErrorArea, error: unknown, step: string): void {
  // A window error with no frame of ours is an extension's, never sent: it must not push one of ours out.
  if (area === 'uncaught' && !(error instanceof Error && stackFrames(error, 1).length)) return;
  const name = error instanceof Error ? errorName(error) : typeof error;
  if (IGNORED_ERROR_NAMES.has(name) || (error instanceof Error && isPdfLibEncryptedError(error))) return;
  const sign = `${name}@${step}`;
  noteEvent(`!${sign}`);
  // A repeat of the newest moves it, so a failure in a loop cannot push an earlier cause out.
  if (earlier[earlier.length - 1]?.[1] === sign) earlier.pop();
  earlier.push([performance.now(), sign]);
  if (earlier.length > MAX_BEFORE) earlier.shift();
}

/** The remembered failures of the last ten minutes, oldest first, each `Name@step:band`. */
function earlierFailures(now = performance.now()): string[] {
  return earlier.filter(([at]) => now - at < BEFORE_MS)
    .map(([at, sign]) => `${sign}:under_${now - at < 10_000 ? '10s' : now - at < 60_000 ? '1m' : '10m'}`);
}

/** Chrome's built-in page translation sets `translated-ltr` / `translated-rtl` on `<html>`. */
function readTranslated(): boolean {
  return safely(() => /\btranslated-(ltr|rtl)\b/.test(document.documentElement.className), false);
}

/**
 * The 7-character commit the page was built from (MEM-19), off the `build` entry of the navigation's
 * `Server-Timing` header (set by middleware.ts), or undefined when it is missing or malformed. The header
 * survives the service worker's Cache API, so cache-served pages carry it too. Never throws.
 */
export function readBuildCommit(): string | undefined {
  return safely(() => {
    return parseBuildCommit(performance.getEntriesByType('navigation'));
  }, undefined);
}

function safely<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    // expected: reporting code must never throw, an unreadable value falls back
    return fallback;
  }
}

type ErrorListener = (error: unknown) => void;
const listeners = new Set<ErrorListener>();

/** Tells `listener` of every failure handed to `reportError`, whether or not it is sent, so a tool can act on its own. Returns the way to stop. */
export function onReportedError(listener: ErrorListener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Every area a call site may name; an uncaught error has its own way in. */
export type ReportArea = Exclude<ErrorArea, 'uncaught'>;

/** What only the call site knows: the slow open's facts, and which island a render error came from. */
type Extra = { open?: OpenFacts; island?: string };

/**
 * Best-effort, fire-and-forget. Production builds only; an error met offline waits in memory and goes out, with the time
 * it happened, when the connection is back;
 * each distinct report at most once per page load (its repeats are counted) and at most
 * `MAX_REPORTS_PER_PAGE` in total; sent to the analytics sink only (a count and
 * a `$exception`), never to `/api/report` (PDK-147). Never throws, never awaits, never changes what the
 * caller does next. `step` names what the call site was doing; every call site
 * passes one (DEBT-27).
 *
 * One already reported (`markReported`) is skipped, so a caller may report whatever reaches it. It takes only an error of ours: name a caught one with `documentFailed`, `codeFailed` or `workFailed` (failed.ts).
 */
export function reportError(area: ReportArea, error: Reportable, step: string, extra?: Extra): void {
  // Reported already, itself or as the error under a second name a caller gave it.
  if (isReported(error) || isReported((error as Error | undefined)?.cause)) return;
  if (isJustOffline(error)) return;
  handOver(area, error, step, extra, callerFrames(reportError));
}

/** A request that failed because the device is offline: the person knows, and nothing here broke. */
const isJustOffline = (error: Error): boolean => safely(() => navigator.onLine === false
  && (dropCause(error.cause) === 'network' || (error.cause as Error | undefined)?.name === 'NetworkError'), false);

/** One of the page's own code files did not load. Kept here, loaded with the page: on a new release every file fetched later is gone too. */
class PageCodeNotLoaded extends CodeError {
  constructor(error: unknown) {
    const file = chunkFileName(error) ?? failedChunk(readChunkTimings());
    super('PageCodeNotLoaded', 'one of our code files did not load', { asset: 'chunk', ...(file ? { chunk: file } : {}), failed_with: error instanceof Error ? errorName(error) : typeof error }, { cause: error });
  }
}

export function reportCodeNotLoaded(error: unknown, step: string): void {
  reportError('chunk_load', new PageCodeNotLoaded(error), step);
}

/** The one way in for an error nobody caught, whatever was thrown: the window handlers and the island boundary. */
export function reportUncaught(error: unknown, step: string, extra?: Extra): void {
  handOver('uncaught', error, step, extra, callerFrames(reportUncaught));
}

/** The frames of whoever called `below`; the reporter's own frames stay in where a browser cannot leave them out. */
function callerFrames(below: (...args: never[]) => void): string[] {
  return safely(() => {
    const here = new Error();
    (Error as { captureStackTrace?: (target: Error, below: unknown) => void }).captureStackTrace?.(here, below);
    return stackFrames(here, MAX_FRAMES);
  }, []);
}

function handOver(area: ErrorArea, error: unknown, step: string, extra: Extra | undefined, caller: string[]): void {
  for (const listener of listeners) safely(() => listener(error), undefined);
  send(area, error, step, extra, caller);
  // After the report is made, so it does not name itself.
  safely(() => noteEarlier(area, error, step), undefined);
}

function send(area: ErrorArea, error: unknown, step: string, extra: Extra | undefined, caller: string[]): void {
  try {
    if (!enabled || typeof navigator.sendBeacon !== 'function') return;
    const report = toErrorReport(area, error, step, {
      ...readPageContext(),
      ...(extra?.open ? { open: extra.open } : {}),
    }, caller);
    if (!report) {
      // A window error outside our code is extension noise, with no counted failure to explain.
      if (area !== 'uncaught') sendDrop(toDropRecord(area, error, step, readBuildCommit(), area === 'chunk_load' ? readChunkTimings() : undefined));
      return;
    }
    // Keyed on the step, so two call sites over one shared throw site stay two.
    // An uncaught error is the exception: if its throw site was already
    // reported from a catch, the escape is the same defect, not a new one.
    const site = `${report.name}|${report.stack[0]}`;
    const key = `${site}|${report.step}`;
    const times = (sent.get(key) ?? 0) + 1;
    if (report.area === 'uncaught' && sentSites.has(site) && times === 1) return;
    sent.set(key, times);
    if (times > 1) {
      if (REPEATS_TOLD.has(times)) out(toRepeatCount(report, times));
      return;
    }
    sentSites.add(site);
    out(toErrorCount(report));
    // Past the cap the count still says which error it was.
    if (sent.size <= MAX_REPORTS_PER_PAGE) sendException(report, error, extra?.island);
  } catch {
    // expected: Reporting must never change what the caller does next.
  }
}

/** The same failure met again on this page: told at these counts only, so fifteen tries in a minute do not read as one. */
const REPEATS_TOLD: ReadonlySet<number> = new Set([2, 5, 15, 50]);
const toRepeatCount = (report: ErrorReport, times: number) => {
  const { properties } = toErrorCount(report);
  return { name: 'error_repeated', properties: { ...properties, times } };
};

type SinkEvent = Parameters<typeof sendToSink>[0];
const MAX_WAITING = 20;
const waiting: [SinkEvent, Date][] = [];

/** To the sink now, or once the page is online again, stamped with when it happened. Kept in memory only. */
function out(event: SinkEvent): void {
  if (navigator.onLine !== false) return void sendToSink(event);
  if (waiting.length === 0) window.addEventListener('online', () => { for (const [late, at] of waiting.splice(0)) sendToSink(late, at); }, { once: true });
  if (waiting.length < MAX_WAITING) waiting.push([event, new Date()]);
}

/** The same report as a `$exception` for the analytics host's error tracking, so it groups it and resolves its frames. Never throws. */
function sendException(report: ErrorReport, error: unknown, island?: string): void {
  try {
    out(toExceptionEvent(report, location.origin, chunkIdsByFile(globalThis._posthogChunkIds), {
      diagnosis: diagnosisOf(error),
      facts: { ...pageFacts(), ...(island ? { island } : {}), stack_from: stackFrom(error as Error), timeline: timeline() },
      causes: causesOf(error as Error),
      own: stackFrames(error as Error, MAX_FRAMES),
    }));
  } catch {
    // expected: telemetry never throws, a failed exception event is simply not sent
  }
}

/** Every error under this one, each with its own frames, so the whole path from the first throw to the report can be read. */
function causesOf(error: Error): ExceptionCause[] {
  const causes: ExceptionCause[] = [];
  let level: unknown = error.cause;
  while (causes.length < MAX_CHAIN_LEVELS && level instanceof Error) {
    causes.push({ name: errorName(level), message: scrubMessage(level.message), stack: stackFrames(level, MAX_FRAMES) });
    level = level.cause;
  }
  return causes;
}

/** A drop's `error_dropped` count, at most once per distinct record and `MAX_DROPS_PER_PAGE` per page; its own budget. */
function sendDrop(record: DropRecord | null): void {
  if (!record || drops.size >= MAX_DROPS_PER_PAGE) return;
  const key = dropRecordField(record, '');
  if (drops.has(key)) return;
  drops.add(key);
  out(toDropCount(record));
}

/** Whether a beacon may go out now: production build, online, and the browser has `sendBeacon`. */
export function canSend(): boolean {
  return enabled && navigator.onLine !== false && typeof navigator.sendBeacon === 'function';
}

/**
 * Hands one JSON payload to `ERROR_REPORT_PATH` with `navigator.sendBeacon`:
 * production builds only, nothing when offline. Never throws. Returns whether
 * the browser accepted it; callers must not change their flow on the answer.
 * Error reports and drops do not use it (they go to the analytics sink); it
 * carries maintenance and rating events.
 */
export function sendBeacon(payload: object): boolean {
  try {
    if (!canSend()) return false;
    return navigator.sendBeacon(
      ERROR_REPORT_PATH,
      new Blob([JSON.stringify(payload)], { type: 'application/json' }),
    );
  } catch {
    // expected: reporting code must never throw, a failed beacon is simply not sent
    return false;
  }
}

/** @testSeam */
export const MAX_REPORTS_PER_PAGE = 10;
/** @testSeam */
export const MAX_DROPS_PER_PAGE = 10;

// Module state, so a page load is the unit of "once" and of the cap.
const sent = new Map<string, number>();
const sentSites = new Set<string>();
const drops = new Set<string>();
// `import.meta.env` exists only under Vite; Playwright specs and scripts import
// modules that reach this one under plain Node, where reading it would throw at
// import time.
let enabled = import.meta.env?.PROD === true;
// Chromium keeps ten frames unless told otherwise, which cuts an async path off before it reaches our own code.
if (enabled) (Error as { stackTraceLimit?: number }).stackTraceLimit = 40;

/** @testSeam */
export function setReportingEnabledForTests(value: boolean): void {
  enabled = value;
}

/** @testSeam */
export function resetErrorReportingForTests(): void {
  sent.clear();
  sentSites.clear();
  drops.clear();
  earlier.length = 0;
  waiting.length = 0;
}

let installed = false;

// Errors a render boundary already reported; the window handler must not send them twice.
const reported = new WeakSet<object>();

/** Marks a thrown value as already reported (no-op for primitives). */
export function markReported(error: unknown): void {
  if (typeof error === 'object' && error !== null) reported.add(error);
}

/** Takes the mark back, for the one place that reports it later (sourceFileGone.ts). */
export function unmarkReported(error: object): void {
  reported.delete(error);
}

/** Whether this thrown value was already reported. */
export function isReported(error: unknown): boolean {
  return typeof error === 'object' && error !== null && reported.has(error);
}

/** Reports window `error` and `unhandledrejection`; calling it twice adds nothing. */
export function installUncaughtErrorReporting(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (event) => {
    if (!isReported(event.error)) reportUncaught(event.error, 'window_error');
  });
  window.addEventListener('unhandledrejection', (event) => {
    if (!isReported(event.reason)) reportUncaught(event.reason, 'unhandled_rejection');
  });
}
