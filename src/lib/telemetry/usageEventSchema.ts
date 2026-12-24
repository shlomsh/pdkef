/**
 * Tool usage events on the wire (DEBT-28): the one schema shared by the
 * browser that sends them (`productAnalytics.ts`) and `api/report.ts`, which
 * counts them per tool per day.
 *
 * Why here and not Vercel Analytics: these went out as Vercel custom events,
 * which the Hobby plan does not record, so the per-tool funnel (a file in,
 * started, ready, failed) was never seen by anyone. They now go to our own
 * address, like error reports and Sign's maintenance events.
 *
 * What travels is `{name, properties: {tool}}`: an event off the list below
 * and the tool's name off the list below. Nothing else: no file, no count, no
 * browser, no time finer than the day the endpoint files it under.
 */

// The imports are `toolIds.js` (ARCH-38) and `errorReportSchema.js`: `api/report.ts` loads this file in the
// deployed function (see errorReportSchema.ts and functionImports.test.js), where a `.ts` specifier fails.
import { TOOL_IDS, type ToolId } from '../app/toolIds.js';
import { OPEN_SIZES, type OpenSize } from './errorReportSchema.js';

/** Every tool that counts as itself: the registry's ids (src/lib/app/toolIds.ts). */
export const ANALYTICS_TOOLS = TOOL_IDS;
export type AnalyticsTool = ToolId;

/**
 * DEBT-61: pages that only count their own views, on `tool_page_viewed` and nothing else. Not tools:
 * ratings, hand-offs and `from` never take them.
 */
const VIEW_ONLY_PAGES = ['home'] as const;
export type ViewOnlyPage = (typeof VIEW_ONLY_PAGES)[number];

/** Pages that hand a file to a tool without being one: the home page's drop area, /open/ and /drive/. */
const SENDER_PAGES = ['home', 'open', 'drive'] as const;
export type HandoffSender = AnalyticsTool | (typeof SENDER_PAGES)[number];

/**
 * In funnel order: `errors:read` prints the columns in this order (DEBT-58).
 * `tool_page_viewed`: the tool page loaded. `tool_first_edit`: the first deliberate change to the
 * file in front of the person since it arrived (an element added, a page moved, an option changed).
 */
export const TOOL_LIFECYCLE_EVENTS = [
  'tool_page_viewed',
  'tool_file_accepted',
  'tool_first_edit',
  'tool_operation_started',
  'tool_result_ready',
  'tool_operation_failed',
] as const;
export type ToolLifecycleEvent = (typeof TOOL_LIFECYCLE_EVENTS)[number];

/**
 * MERGE-26's pilot, counted apart from the funnel so its columns stay as they are. `tool_drive_shown`:
 * the button appeared for someone already connected to Google. `tool_drive_tapped`: they tapped it.
 * `tool_drive_saved` / `tool_drive_failed`: what the /drive/ tab answered. Tapped with neither answer
 * means the tab was closed first. Each carries the tool's name and nothing from the file or the account.
 */
const DRIVE_SAVE_EVENTS = ['tool_drive_shown', 'tool_drive_tapped', 'tool_drive_saved', 'tool_drive_failed'] as const;
type DriveSaveEvent = (typeof DRIVE_SAVE_EVENTS)[number];

/**
 * `worker_downloads` (MEM-45): requests this browser's offline-copy worker sent to the server since the
 * last report, by kind: installing the offline copy (`install`), updating it after a deploy (`update`),
 * adding a tool to it (`addtool`), refreshing a page in it (`refresh`), and passing a page's request on
 * (`forwarded`). Counts as buckets. `unmeasured` when the browser cannot tell. At least one of the six is present.
 * @testSeam
 */
export const DOWNLOAD_BUCKETS = ['1', '2-5', '6-10', '11-20', '21-40', '41-80', '81+'] as const;
export type DownloadBucket = (typeof DOWNLOAD_BUCKETS)[number];
export const DOWNLOAD_KINDS = ['install', 'update', 'addtool', 'refresh', 'forwarded'] as const;
export type DownloadKind = (typeof DOWNLOAD_KINDS)[number];

/**
 * `tool_file_size` (PDK-165): when a PDF opens in Redact, how big the file and the device were, as bands
 * only: `size` (the bands an error report uses), `pages` and `memory` (the browser's own rounded figure, left
 * out when it does not tell). Goes to the analytics address only, never to `/api/report`. Tool pages only.
 * @testSeam
 */
export const PAGE_BANDS = ['0', '1', '2_10', '11_50', '51_200', 'over_200'] as const;
export type PageBand = (typeof PAGE_BANDS)[number];
/** @testSeam */
export const MEMORY_BANDS = ['up_to_2gb', 'up_to_4gb', 'up_to_8gb', 'up_to_16gb', 'over_16gb'] as const;
export type MemoryBand = (typeof MEMORY_BANDS)[number];
const FILE_SIZE_EVENT = 'tool_file_size';

/**
 * PDK-181: Redact checks the saved copy before it leaves the page. `tool_check_result`: how one check ended, `result`
 * `clean`, `held` (something was found) or `unchecked` (it could not run, so the copy went). `tool_hold_answer`: what
 * the person did about a held copy, `answer` `fix`, `anyway` (Download, Share or Use it anyway) or `neither` (they
 * changed the document themselves, asked again or left the editor; a closed tab sends no answer at all). Both say why it was held,
 * each reason a flag that is only ever the literal true: `why_word` (a covered or deleted word appears elsewhere),
 * `why_box` (a box is not solid), `why_structure` (the file's page structure is wrong), `why_detail` (a file detail
 * survived). A result also carries `ms`, the time the check took (PDK-226). Never the word, a page or a count. Analytics address only, never `/api/report`.
 */
const CHECK_RESULT_EVENT = 'tool_check_result';
const HOLD_ANSWER_EVENT = 'tool_hold_answer';
const CHECK_RESULTS = ['clean', 'held', 'unchecked'] as const;
export type CheckResult = (typeof CHECK_RESULTS)[number];
const HOLD_ANSWERS = ['fix', 'anyway', 'neither'] as const;
export type HoldAnswer = (typeof HOLD_ANSWERS)[number];
const HOLD_REASONS = ['word', 'box', 'structure', 'detail'] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];
type WhyKey = `why_${HoldReason}`;
const WHY_KEYS = HOLD_REASONS.map((reason): WhyKey => `why_${reason}`);

/**
 * `tool_save_timing`: once per PDF Redact has made and checked, how long each step took, as bands, and what kind of
 * file and device it was: `t_load`, `t_open`, `t_draw`, `t_encode` (part of draw), `t_finish`, `t_check` (a step that
 * did not happen is left out), `size`, `pages`, `covered` (pages turned into pictures), `boxes`, `memory`, `cores`, and
 * the flags `has_blur`, `has_delete`, `picture_only`, `was_hidden`, only ever the literal true. Analytics address only.
 * @testSeam
 */
export const STAGE_BANDS = ['le250ms', 'le1s', 'le2.5s', 'le4s', 'le10s', 'gt10s'] as const;
export type StageBand = (typeof STAGE_BANDS)[number];
/** @testSeam */
export const CORE_BANDS = ['up_to_2', 'up_to_4', 'up_to_8', 'over_8'] as const;
export type CoreBand = (typeof CORE_BANDS)[number];
export const SAVE_STAGES = ['load', 'open', 'draw', 'encode', 'finish', 'check'] as const;
export type SaveStage = (typeof SAVE_STAGES)[number];
type StageKey = `t_${SaveStage}`;
const STAGE_KEYS = SAVE_STAGES.map((stage): StageKey => `t_${stage}`);
const SAVE_FLAGS = ['has_blur', 'has_delete', 'picture_only', 'was_hidden'] as const;
type SaveFlag = (typeof SAVE_FLAGS)[number];
const SAVE_ONLY_KEYS = [...STAGE_KEYS, 'covered', 'boxes', 'cores', ...SAVE_FLAGS] as const;
const SAVE_TIMING_EVENT = 'tool_save_timing';

export type UsageEventName = ToolLifecycleEvent | DriveSaveEvent | 'worker_downloads' | typeof FILE_SIZE_EVENT | typeof CHECK_RESULT_EVENT | typeof HOLD_ANSWER_EVENT | typeof SAVE_TIMING_EVENT;
const USAGE_EVENTS: readonly UsageEventName[] = [...TOOL_LIFECYCLE_EVENTS, ...DRIVE_SAVE_EVENTS, 'worker_downloads', FILE_SIZE_EVENT, CHECK_RESULT_EVENT, HOLD_ANSWER_EVENT, SAVE_TIMING_EVENT];

/**
 * `build` (DEBT-44): the 7-character commit the page was built from, as in an error report, so a
 * day's failures can be told apart by release. Optional: a build without the stamp, or a cached
 * older build, sends `{tool}` alone.
 *
 * `first` (DEBT-48): true on the first event of its kind from this tool in a page load, so the
 * endpoint can also count page loads. Only ever the literal true; it says nothing about the person or file.
 *
 * `nav` (DEBT-57): on a `first` event only, how the page load started, as the browser's own
 * navigation timing names it. 178 page loads opened a file in Redact on 19 Oct 2026 against about 33
 * visitors, and nothing could say whether they were reloads or fresh arrivals. It links no page load
 * to another.
 */
export const NAVIGATION_TYPES = ['navigate', 'reload', 'back_forward', 'prerender'] as const;
export type NavigationType = (typeof NAVIGATION_TYPES)[number];

/**
 * `source` (DEBT-58): how the file in front of the person got there. On `tool_file_accepted` it is
 * that arrival; on every later event (first edit, started, ready, failed) it is the arrival of the
 * file those events are about, so the fresh lane and the resume lane can be read apart from daily
 * counts alone. Never on `tool_page_viewed`, nor on `tool_hold_answer` (opening another file is itself an answer).
 *   pick / drop / paste - chosen here; replace - chosen over a loaded file;
 *   recent - a recent-file tile on the home page; handoff - another tool's done row;
 *   restore - the tool reopened the work it was on, with nobody asking;
 *   camera - the first page of a scan came from the camera.
 * @testSeam
 */
export const FILE_SOURCES = ['pick', 'drop', 'paste', 'replace', 'recent', 'handoff', 'restore', 'camera'] as const;
export type FileSource = (typeof FILE_SOURCES)[number];

/**
 * `visit` (DEBT-58): on `tool_page_viewed` only, whether this browser has opened a PDkef tool page
 * before and how long ago, decided on the device from a day it keeps for itself and never sends.
 * `new`, or returning: `today`, `week` (1-7 days), `month` (8-30), `older`. It links nothing.
 * @testSeam
 */
export const VISITS = ['new', 'today', 'week', 'month', 'older'] as const;
export type Visit = (typeof VISITS)[number];

/**
 * `since` (MEM-45): on `tool_page_viewed` only, how long since this browser's first view of a PDkef
 * page, worked out on the device from a day it keeps for itself; only the bucket travels.
 * `first`, or: `day` (the same day), `week` (1-7 days), `month` (8-30), `quarter` (31-90), `older`.
 * @testSeam
 */
export const SINCES = ['first', 'day', 'week', 'month', 'quarter', 'older'] as const;
export type Since = (typeof SINCES)[number];

/**
 * `tools`, `newtool`, `firsttool` (MEM-45): on a tool page's `tool_page_viewed` only, decided on the
 * device from the list of tools this browser has opened, which it keeps for itself and never sends:
 * how many tools it has opened (this one included), whether this page view is its first of this tool,
 * and the first tool it opened. Left out when the browser was first seen before the list existed. It
 * links nothing.
 * @testSeam
 */
const TOOL_COUNTS = ['1', '2', '3', '4+'] as const;
export type ToolCount = (typeof TOOL_COUNTS)[number];

/**
 * MEM-45: how the site performs for a real visitor, as buckets and never raw values. On
 * `tool_page_viewed`: `net` and `local` count this page's own requests (reached the network / answered
 * on the device), `lcp` is the largest contentful paint and `ready` (tool pages only) is the time to the
 * tool island's mount. On `tool_file_accepted` and `tool_result_ready`: `ms`, the time to open a file and
 * the time an operation took, without a person's wait on a held copy (PDK-226). A measure the browser cannot give is left out, never guessed.
 * @testSeam
 */
export const COUNT_BUCKETS = ['0', '1', '2-5', '6-15', '16-30', '31-50', '51+'] as const;
export type CountBucket = (typeof COUNT_BUCKETS)[number];
export const TIME_BUCKETS = ['le1s', 'le2.5s', 'le4s', 'gt4s'] as const;
export type TimeBucket = (typeof TIME_BUCKETS)[number];

export type UsageEvent = Readonly<{
  name: UsageEventName;
  properties: Readonly<{
    tool: AnalyticsTool | ViewOnlyPage;
    build?: string;
    first?: true;
    nav?: NavigationType;
    source?: FileSource;
    /** With `source: 'handoff'` on `tool_file_accepted` only: the tool or page that handed the file on. */
    from?: HandoffSender;
    visit?: Visit;
    since?: Since;
    tools?: ToolCount;
    newtool?: true;
    firsttool?: AnalyticsTool;
    net?: CountBucket;
    local?: CountBucket;
    lcp?: TimeBucket;
    ready?: TimeBucket;
    ms?: TimeBucket;
    size?: OpenSize;
    pages?: PageBand;
    memory?: MemoryBand;
    install?: DownloadBucket;
    update?: DownloadBucket;
    addtool?: DownloadBucket;
    refresh?: DownloadBucket;
    forwarded?: DownloadBucket;
    unmeasured?: true;
    result?: CheckResult;
    answer?: HoldAnswer;
    covered?: PageBand;
    boxes?: CountBucket;
    cores?: CoreBand;
  } & { [Key in WhyKey]?: true } & { [Key in StageKey]?: StageBand } & { [Key in SaveFlag]?: true }>;
}>;

const BUILD = /^[0-9a-f]{7}$/;

const has = (list: readonly string[], value: unknown): boolean =>
  typeof value === 'string' && list.includes(value);

/** True for a tool or page that may be named as a hand-off's sender. */
export const isHandoffSender = (value: unknown): value is HandoffSender =>
  has(ANALYTICS_TOOLS, value) || has(SENDER_PAGES, value);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function exactKeys(value: object, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  return actual.length === keys.length && [...keys].sort().every((key, i) => key === actual[i]);
}

const OPTIONAL_KEYS = ['build', 'first', 'nav', 'source', 'from', 'visit', 'since', 'tools', 'newtool', 'firsttool', 'net', 'local', 'lcp', 'ready', 'ms', 'size', 'pages', 'memory', ...DOWNLOAD_KINDS, 'unmeasured', 'result', 'answer', ...WHY_KEYS, ...SAVE_ONLY_KEYS] as const;

/** The properties only `tool_save_timing` carries: all off every other event, `covered` and `boxes` always on it. */
function saveTimingFits(name: unknown, p: Record<string, unknown>): boolean {
  if (name !== SAVE_TIMING_EVENT) return !SAVE_ONLY_KEYS.some((key) => key in p);
  return has(PAGE_BANDS, p.covered) && has(COUNT_BUCKETS, p.boxes)
    && (!('cores' in p) || has(CORE_BANDS, p.cores))
    && STAGE_KEYS.every((key) => !(key in p) || has(STAGE_BANDS, p[key]))
    && SAVE_FLAGS.every((key) => !(key in p) || p[key] === true);
}

/**
 * Accepts exactly `{name, properties: {tool}}` plus any of the optional properties above, each value
 * off its list or in its shape, each only where its comment allows, and nothing else. Run on both
 * sides, like `parseErrorReport`.
 */
export function parseUsageEvent(value: unknown): UsageEvent | null {
  if (!isPlainObject(value) || !exactKeys(value, ['name', 'properties'])) return null;
  const { name, properties } = value;
  if (!has(USAGE_EVENTS, name)) return null;
  if (!isPlainObject(properties)) return null;
  const present = OPTIONAL_KEYS.filter((key) => key in properties);
  if (!exactKeys(properties, ['tool', ...present])) return null;
  const p = properties as Record<string, unknown>;
  const on = (key: (typeof OPTIONAL_KEYS)[number]) => present.includes(key);
  const worker = name === 'worker_downloads';
  if (!has(ANALYTICS_TOOLS, p.tool) && !((name === 'tool_page_viewed' || worker) && has(VIEW_ONLY_PAGES, p.tool))) return null;
  if (!saveTimingFits(name, p)) return null;
  const fileSize = name === FILE_SIZE_EVENT || name === SAVE_TIMING_EVENT;
  if (fileSize ? !on('size') || !on('pages') : on('size') || on('pages') || on('memory')) return null;
  if (on('size') && !has(OPEN_SIZES, p.size)) return null;
  if (on('pages') && !has(PAGE_BANDS, p.pages)) return null;
  if (on('memory') && !has(MEMORY_BANDS, p.memory)) return null;
  const checked = name === CHECK_RESULT_EVENT;
  const answered = name === HOLD_ANSWER_EVENT;
  const why = WHY_KEYS.filter(on);
  if (checked ? !has(CHECK_RESULTS, p.result) : on('result')) return null;
  if (answered ? !has(HOLD_ANSWERS, p.answer) : on('answer')) return null;
  // A held copy always has a reason, and nothing else ever does.
  if ((answered || (checked && p.result === 'held')) !== why.length > 0 || why.some((key) => p[key] !== true)) return null;
  const counted = DOWNLOAD_KINDS.filter(on);
  if (worker && present.some((key) => key !== 'unmeasured' && !(DOWNLOAD_KINDS as readonly string[]).includes(key))) return null;
  if (worker ? !counted.length && !on('unmeasured') : counted.length || on('unmeasured')) return null;
  if (counted.some((kind) => !has(DOWNLOAD_BUCKETS, p[kind])) || (on('unmeasured') && p.unmeasured !== true)) return null;
  if (on('build') && (typeof p.build !== 'string' || !BUILD.test(p.build))) return null;
  if (on('first') && p.first !== true) return null;
  if (on('nav') && (!on('first') || !has(NAVIGATION_TYPES, p.nav))) return null;
  if (on('source') && (name === 'tool_page_viewed' || answered || !has(FILE_SOURCES, p.source))) return null;
  if (on('from') && (name !== 'tool_file_accepted' || p.source !== 'handoff' || !isHandoffSender(p.from))) return null;
  if (on('visit') && (name !== 'tool_page_viewed' || !has(VISITS, p.visit))) return null;
  if (on('since') && (name !== 'tool_page_viewed' || !has(SINCES, p.since))) return null;
  const viewed = name === 'tool_page_viewed';
  const toolPage = viewed && p.tool !== 'home';
  if (on('tools') && (!toolPage || !has(TOOL_COUNTS, p.tools) || !on('firsttool'))) return null;
  if (on('newtool') && (!toolPage || p.newtool !== true || !on('tools'))) return null;
  if (on('firsttool') && (!toolPage || !has(ANALYTICS_TOOLS, p.firsttool) || !on('tools'))) return null;
  if (on('net') && (!viewed || !has(COUNT_BUCKETS, p.net))) return null;
  if (on('local') && (!viewed || !has(COUNT_BUCKETS, p.local))) return null;
  if (on('lcp') && (!viewed || !has(TIME_BUCKETS, p.lcp))) return null;
  if (on('ready') && (!viewed || p.tool === 'home' || !has(TIME_BUCKETS, p.ready))) return null;
  if (on('ms') && ((name !== 'tool_file_accepted' && name !== 'tool_result_ready' && !checked) || !has(TIME_BUCKETS, p.ms))) return null;
  return Object.freeze({
    name: name as UsageEventName,
    properties: Object.freeze({
      tool: p.tool as AnalyticsTool | ViewOnlyPage,
      ...(on('build') ? { build: p.build as string } : {}),
      ...(on('first') ? { first: true as const } : {}),
      ...(on('nav') ? { nav: p.nav as NavigationType } : {}),
      ...(on('source') ? { source: p.source as FileSource } : {}),
      ...(on('from') ? { from: p.from as HandoffSender } : {}),
      ...(on('visit') ? { visit: p.visit as Visit } : {}),
      ...(on('since') ? { since: p.since as Since } : {}),
      ...(on('tools') ? { tools: p.tools as ToolCount } : {}),
      ...(on('newtool') ? { newtool: true as const } : {}),
      ...(on('firsttool') ? { firsttool: p.firsttool as AnalyticsTool } : {}),
      ...(on('net') ? { net: p.net as CountBucket } : {}),
      ...(on('local') ? { local: p.local as CountBucket } : {}),
      ...(on('lcp') ? { lcp: p.lcp as TimeBucket } : {}),
      ...(on('ready') ? { ready: p.ready as TimeBucket } : {}),
      ...(on('ms') ? { ms: p.ms as TimeBucket } : {}),
      ...(on('size') ? { size: p.size as OpenSize } : {}),
      ...(on('pages') ? { pages: p.pages as PageBand } : {}),
      ...(on('memory') ? { memory: p.memory as MemoryBand } : {}),
      ...Object.fromEntries(counted.map((kind) => [kind, p[kind]])),
      ...(on('unmeasured') ? { unmeasured: true as const } : {}),
      ...(on('result') ? { result: p.result as CheckResult } : {}),
      ...(on('answer') ? { answer: p.answer as HoldAnswer } : {}),
      ...Object.fromEntries(why.map((key) => [key, true])),
      ...Object.fromEntries(SAVE_ONLY_KEYS.filter(on).map((key) => [key, p[key]])),
    }),
  });
}

/**
 * The counter field an event is stored under: `tool_result_ready|merge`, with its build
 * `tool_result_ready|merge|08e10cf`, and with a source `tool_result_ready|merge|08e10cf|restore`
 * (`-` in the build slot when there is none: `tool_result_ready|merge|-|restore`). `errors:read`
 * reads all three shapes.
 */
export function usageEventField(event: UsageEvent): string {
  const { tool, build, source } = event.properties;
  if (source) return `${event.name}|${tool}|${build ?? '-'}|${source}`;
  return build ? `${event.name}|${tool}|${build}` : `${event.name}|${tool}`;
}

/**
 * Everything about a page load's first event of its kind, in one counter so it costs one command
 * (DEBT-58, replacing DEBT-48's `once:` and DEBT-57's `nav:` fields, which older days still hold): `pg:<event>|<tool>|<source>|<from>|<nav>|<visit>`,
 * `-` for each one absent, and MEM-45's `|<since>` appended only when the view carries one. Undefined on an event that is not `first`.
 */
export const usagePageField = (event: UsageEvent): string | undefined => {
  const { tool, first, source, from, nav, visit, since } = event.properties;
  if (!first) return undefined;
  return `pg:${event.name}|${tool}|${source ?? '-'}|${from ?? '-'}|${nav ?? '-'}|${visit ?? '-'}${since ? `|${since}` : ''}`;
};


/**
 * MEM-45: the one counter an event's measures go under, so they cost one command: a page view's
 * `perf:<tool>:<visit>:<net>:<local>:<lcp>:<ready>` (`-` for each one absent; the view's visit rides along so a
 * returning view's requests can be read apart from a new one's) and a timing's
 * `ms:<event>:<tool>:<bucket>`. Undefined when the event carries no measure.
 */
export const usageMeasureField = (event: UsageEvent): string | undefined => {
  const { tool, visit, net, local, lcp, ready, ms } = event.properties;
  if (event.name === 'tool_page_viewed') {
    return net || local || lcp || ready ? `perf:${tool}:${visit ?? '-'}:${net ?? '-'}:${local ?? '-'}:${lcp ?? '-'}:${ready ?? '-'}` : undefined;
  }
  return ms ? `ms:${event.name}:${tool}:${ms}` : undefined;
};
