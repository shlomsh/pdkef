/**
 * Anonymous product-health telemetry boundary.
 *
 * This is deliberately smaller than an event SDK's general API. It is the only
 * place tool code can emit lifecycle events, so document-derived values cannot
 * quietly become analytics properties.
 *
 * These go to the analytics address only, never to our own `/api/report` (PDK-150). With no address
 * configured nothing is sent or counted.
 */

import { noteEvent } from './timeline.ts';
import { sendToSink } from './analyticsSink.ts';
import { resetFileArrivalForTests, takeArrival, takeArrivalTime, type Arrival } from '../handoff/fileArrival.ts';
import { collectPageMeasures, navigationType, pageSettled, pageViewMeasures, parseBuildCommit, timeBucket } from './pagePerformance.ts';
import { parseUsageEvent, type AnalyticsTool, type CheckResult, type DocumentCount, type HoldAnswer, type HoldReason, type LeftWork, type UsageEvent, type UsageEventName, type Since, type ViewOnlyPage, type Visit, type VideoPlace } from './usageEventSchema';
import { memoryBand, pageBand, sizeBand } from './factBands.ts';
import { deviceLimits } from './deviceLimits.ts';
import { prepareToolHistory } from './toolHistory.ts';
import { readAndStampVisits } from './visitRecency.ts';
import { watchWorkerDownloads } from './workerDownloads.ts';

// The event and tool lists live in the schema (DEBT-28).
export {
  ANALYTICS_TOOLS,
  TOOL_LIFECYCLE_EVENTS,
  parseUsageEvent,
  type AnalyticsTool,
  type ToolLifecycleEvent,
  type UsageEvent,
} from './usageEventSchema';

export const MAX_USAGE_EVENTS_PER_PAGE = 40;
let handedOff = 0;
// `event|tool` pairs already handed off this page load; the next one of a pair is not `first`.
const seen = new Set<string>();

// The arrival of the file in front of the person (DEBT-58), and whether its first edit went out.
let current: Arrival | undefined;
let accepted = false;
let editSent = false;
// MEM-45: when the operation in progress started (performance.now), for `tool_result_ready`'s ms.
let startedAt: number | undefined;
// PDK-226: when the check held that operation's copy. The person's time to answer is not the operation's.
let heldAt: number | undefined;
// The visit and since buckets, read and stamped once per page load.
let visit: { value: { visit: Visit; since: Since } | undefined } | null = null;
// MEM-45: the tools-opened props for this page load's tool, prepared once and stamped when the view is handed off.
let history: { tool: string; value: ReturnType<typeof prepareToolHistory> } | null = null;
// MEM-45: whether this page load already asked the offline-copy worker for its download counts.
let watching = false;

export function resetUsageEventsForTests(): void {
  handedOff = 0;
  seen.clear();
  current = undefined;
  accepted = false;
  editSent = false;
  startedAt = undefined;
  heldAt = undefined;
  visit = null;
  history = null;
  watching = false;
  resetFileArrivalForTests();
}

function pageVisit(): { visit: Visit; since: Since } | undefined {
  visit ??= { value: readAndStampVisits() };
  return visit.value;
}

function pageHistory(tool: AnalyticsTool | ViewOnlyPage, visits: unknown): ReturnType<typeof prepareToolHistory> {
  if (!visits || tool === 'home') return undefined;
  if (history?.tool !== tool) history = { tool, value: prepareToolHistory(tool) };
  return history.value;
}

const SOURCE_EVENTS: readonly UsageEventName[] = [
  'tool_first_edit',
  'tool_operation_started',
  'tool_result_ready',
  'tool_operation_failed',
];

/** The arrival properties an event carries: its own for an accepted file, the current one's source after. */
function arrivalProps(event: UsageEventName, arrival: Arrival | undefined): Partial<Arrival> {
  if (!arrival) return {};
  if (event === 'tool_file_accepted') return arrival;
  return SOURCE_EVENTS.includes(event) ? { source: arrival.source } : {};
}

/** The source of the file in front of the person, for the events that are about it. */
const currentSource = (): Partial<Arrival> => (current ? { source: current.source } : {});

/** The browser's navigation timing entries, read once per event; none for a browser without navigation timing. */
function navigationEntries(): PerformanceEntryList {
  try {
    return performance.getEntriesByType('navigation');
  } catch {
    // expected: a browser without navigation timing sends the event without nav or build
    return [];
  }
}

// MEM-45: only a person's own pick, drop, paste or replace is timed, and only while its mark is fresh: an
// older one belongs to a file that was turned away, not to the one being accepted now.
const TIMED_SOURCES: readonly string[] = ['pick', 'drop', 'paste', 'replace'];
const MAX_MARK_AGE_MS = 60_000;

/** A file's time to be accepted (from its arrival mark) or an operation's time to be ready (from its start). */
function timingBucket(event: UsageEventName, arrival?: { source?: string; at?: number }) {
  if (event === 'tool_operation_started') {
    startedAt = now();
    heldAt = undefined; // a new operation has no wait of the old one's to leave out
  }
  if (event === 'tool_file_accepted') {
    const end = now();
    if (!arrival?.source || !TIMED_SOURCES.includes(arrival.source) || arrival.at === undefined || end === undefined) return undefined;
    return end - arrival.at > MAX_MARK_AGE_MS ? undefined : timeBucket(end - arrival.at);
  }
  if (event !== 'tool_result_ready') return undefined;
  const bucket = sinceBucket(startedAt);
  startedAt = undefined;
  return bucket;
}

/** Hands one funnel event to the analytics address by beacon; capped per page, never throws. */
export function reportToolLifecycleEvent(event: UsageEventName, tool: AnalyticsTool, options: { untimed?: true } = {}): void {
  noteEvent(event);
  if (event === 'tool_page_viewed') void reportPageView(tool, now()); // reason: reportPageView catches everything itself
  else report(event, tool, {}, options.untimed);
}

const now = (): number | undefined => (typeof performance?.now === 'function' ? performance.now() : undefined);

/** Milliseconds since `from`, as a bucket; undefined when either end is unknown. */
const sinceBucket = (from: number | undefined) => {
  const end = now();
  return from === undefined || end === undefined ? undefined : timeBucket(end - from);
};

/**
 * MEM-45: the page view goes out once the window has loaded, so its request counts cover the page's own
 * load, carrying the measures the browser can give. `ready` is the time from navigation start to this
 * call, which the tool island makes from its first mount effect; the home page has none.
 */
async function reportPageView(tool: AnalyticsTool | ViewOnlyPage, mountedAt?: number): Promise<void> {
  // The view carries the time the page asked for it, before the settle wait, so it sorts ahead of later events.
  const at = new Date();
  try {
    // A page hidden before it loaded still counts: the view goes out at once, with no measures.
    const measures = (await pageSettled()) === 'loaded' ? await collectPageMeasures() : {};
    report('tool_page_viewed', tool, pageViewMeasures(measures, tool, mountedAt), false, at);
  } catch {
    // expected: a measure that cannot be taken never stops the view from counting
  }
}

/**
 * DEBT-61: the home page's one page view, with the same visit bucket and the same last-visit day as
 * the tool pages, so a person is counted once a day on the first PDkef page they see.
 */
export function reportHomePageView(): void {
  void reportPageView('home'); // reason: reportPageView catches everything itself
}

type Measures = Partial<Pick<UsageEvent['properties'], 'net' | 'local' | 'lcp' | 'ready' | 'ms'>>;

function report(event: UsageEventName, tool: AnalyticsTool | ViewOnlyPage, measures: Measures = {}, untimed = false, at?: Date): void {
  try {
    const navEntries = navigationEntries();
    const build = parseBuildCommit(navEntries);
    const pair = `${event}|${tool}`;
    const first = !seen.has(pair);
    const nav = navigationType(navEntries, first);
    const arrival = event === 'tool_file_accepted' ? takeArrival() : current;
    const ms = untimed ? undefined : timingBucket(event, event === 'tool_file_accepted' ? { source: arrival?.source, at: takeArrivalTime() } : undefined);
    if (event === 'tool_file_accepted') pageVisit(); // read before this file is stored: a recent file reads as an earlier visit
    const visits = event === 'tool_page_viewed' ? pageVisit() : undefined;
    const toolHistory = event === 'tool_page_viewed' ? pageHistory(tool, visits) : undefined;
    const parsed = parseUsageEvent({
      name: event,
      properties: {
        tool,
        ...(build ? { build } : {}),
        ...(first ? { first } : {}),
        ...(nav ? { nav } : {}),
        ...arrivalProps(event, arrival),
        ...(visits ?? {}),
        ...(toolHistory?.props ?? {}),
        ...measures,
        ...(ms ? { ms } : {}),
      },
    });
    // An acceptance nobody marked after a first one (Merge's Undo bringing back the last file it
    // removed) continues the file in front of the person: it keeps that file's source and first edit.
    if (event === 'tool_file_accepted' && (arrival || !accepted)) {
      current = arrival;
      accepted = true;
      editSent = false;
    }
    if (!handOff(parsed, at)) return;
    seen.add(pair);
    toolHistory?.commit();
    if (toolHistory) history = null; // a second view of this page load reads the stamped list
    if (event === 'tool_page_viewed') watchDownloads(tool);
  } catch {
    // expected: Analytics must never alter an offline or local document workflow.
  }
}

/** Sends one checked event, counted against the page's cap; false when it was invalid, past the cap or not taken by the browser. */
function handOff(parsed: UsageEvent | null, at?: Date): boolean {
  if (!parsed || handedOff >= MAX_USAGE_EVENTS_PER_PAGE || !sendToSink(parsed, at)) return false;
  handedOff += 1;
  return true;
}

/** MEM-45: once per page load, after its view went out: the worker's download counts. */
function watchDownloads(tool: AnalyticsTool | ViewOnlyPage): void {
  if (watching) return;
  watching = true;
  watchWorkerDownloads((props) => {
    handOff(parseUsageEvent({ name: 'worker_downloads', properties: { tool, ...props } }));
  });
}

/**
 * PDK-165: a PDF opened in a tool, as bands only (size, pages, the device's memory when the browser tells).
 * Never the exact figures. Sets how much memory drawn pages may spend.
 */
export function reportFileSize(tool: AnalyticsTool, file: { bytes: number; pages: number }): void {
  const memory = deviceLimits.memory_gb;
  reportFileEvent('tool_file_size', tool, {
    ...currentSource(),
    size: sizeBand(file.bytes),
    pages: pageBand(file.pages),
    ...(memory ? { memory: memoryBand(memory) } : {}),
  });
}

const whyFlags = (reasons: readonly HoldReason[]) => Object.fromEntries(reasons.map((reason) => [`why_${reason}`, true]));

/**
 * PDK-181: how one check of the saved copy ended, on a hold why (as categories only), and how long it took (as a
 * band). A hold starts the wait that `reportHoldAnswer` ends.
 */
export function reportCheckResult(tool: AnalyticsTool, result: CheckResult, { reasons = [], tookMs }: { reasons?: readonly HoldReason[]; tookMs?: number } = {}): void {
  if (result === 'held') heldAt = now();
  const ms = timeBucket(tookMs);
  reportFileEvent('tool_check_result', tool, { ...currentSource(), result, ...whyFlags(reasons), ...(ms ? { ms } : {}) });
}

/** PDK-226: moves the operation's start past the wait on its held copy, so the result's time is only our work. */
function leaveOutHoldWait(): void {
  const end = now();
  if (startedAt !== undefined && heldAt !== undefined && end !== undefined) startedAt += end - heldAt;
  heldAt = undefined;
}

/** PDK-181: what the person did about a held copy, with why it was held. No source: opening another file is itself an answer. */
export function reportHoldAnswer(tool: AnalyticsTool, answer: HoldAnswer, reasons: readonly HoldReason[]): void {
  leaveOutHoldWait();
  reportFileEvent('tool_hold_answer', tool, { answer, ...whyFlags(reasons) });
}

/** A press that opened the tool's video inside the tool. */
export function reportVideoPlayed(tool: AnalyticsTool, place: VideoPlace): void {
  reportFileEvent('tool_video_played', tool, { place });
}

/** PDK-280: where the work on the file stood when the page was hidden, as bands only. */
export function reportLeft(tool: AnalyticsTool, left: LeftWork): void {
  reportFileEvent('tool_left', tool, { ...currentSource(), ...left });
}

/** PDK-281: how the document in front of the person came in, and how new the browser is, kept beside it for its later stages. */
export function documentStart(): Pick<DocumentCount, 'source' | 'visit'> {
  const visits = pageVisit();
  return { ...currentSource(), ...(visits ? { visit: visits.visit } : {}) };
}

/** PDK-281: a stage of one document, as bands only and with nothing that names it. */
export function reportDocument(tool: AnalyticsTool, count: DocumentCount): void {
  reportFileEvent('tool_document', tool, count);
}

/** An event about the file in front of the person, with the build and `first`. Never throws. */
function reportFileEvent(name: UsageEventName, tool: AnalyticsTool, properties: Partial<UsageEvent['properties']>): void {
  try {
    const pair = `${name}|${tool}`;
    const build = parseBuildCommit(navigationEntries());
    const first = !seen.has(pair);
    const parsed = parseUsageEvent({ name, properties: { tool, ...(build ? { build } : {}), ...(first ? { first } : {}), ...properties } });
    if (handOff(parsed)) seen.add(pair);
  } catch {
    // expected: Analytics must never alter an offline or local document workflow.
  }
}

/**
 * DEBT-58: call on every committed, deliberate change to
 * the loaded file (an element added, a page moved, an option changed); never from pointermove. Sends
 * `tool_first_edit` once per accepted file and is a no-op after (and before any file is accepted),
 * so call sites need no state.
 */
export function reportEdit(tool: AnalyticsTool): void {
  if (!accepted || editSent) return;
  editSent = true;
  reportToolLifecycleEvent('tool_first_edit', tool);
}

/** A finished result. Sends `tool_result_ready`; when no operation is open, sends the started-and-ready pair back to back, untimed. */
export function reportResult(tool: AnalyticsTool): void {
  // With no timed start waiting for its result, the start goes out first and the pair is untimed.
  report('tool_result_ready', tool, {}, startedAt === undefined && (report('tool_operation_started', tool, {}, true), true));
}

/** A result handed to another tool. Counts as a result when this page load has reported none for the tool yet; a no-op after. */
export function reportHandedOn(tool: AnalyticsTool): void {
  if (!seen.has(`tool_result_ready|${tool}`)) reportResult(tool);
}
