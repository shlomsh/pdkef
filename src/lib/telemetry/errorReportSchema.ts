/**
 * Anonymous error reports (DEBT-17, DEBT-27): the one schema a defect may be described
 * in, shared by the browser that sends it and the same-origin endpoint
 * (`api/report.ts`) that receives it.
 *
 * Why: nothing that happens on a person's device was observable to us at all,
 * and a detector throwing on one iPhone took a day and five wrong theories to
 * learn. A report says which part of the app failed, what threw, the path
 * through our own built JavaScript that led there, and a few facts about the
 * page - enough to troubleshoot, never anything about a document.
 *
 * What may travel, and nothing else. Every field is a position in our own
 * code, an identifier our code wrote, a closed list, a bucket or a flag:
 * - `area`, off the closed list below;
 * - `name`, the error's name, an identifier from program text
 *   (`errorIdentity.ts`);
 * - `stack`, the frames inside `/_astro/`, `/site/` and `/shared/`, top first, at most
 *   `MAX_FRAMES`, each `chunk.hash.js:line:col` or, for the stable-named files, `site/entry.js:line:col`. `stack[0]` is the fingerprint counts use;
 * - `step`, a label the call site wrote (`thumbnail`, `export`), an identifier;
 * - `tool`, the page's path (`/sign/`, `/he/sign/`), never a query or fragment;
 * - `actions`, the last few things the person did in the tool (`add_files`, `clear_all`), names off
 *   the closed list below, oldest first, at most `MAX_ACTIONS`. Names only: no file name, count,
 *   position or text (DEBT-31);
 *   Optional when parsing: a tab on a cached older build (the service worker keeps old builds alive,
 *   and a rolling deploy does the same) sends the eight other fields, and dropping those reports
 *   would lose crashes exactly when they matter; a missing `actions` parses as `[]`;
 * - `build`, the first 7 lowercase hex characters of the commit the page was deployed from. It names the
 *   release the page came from, a position in our own history like a chunk name, and nothing about a
 *   document or a person. The chunk hash identifies a build only by rebuilding history; the commit
 *   names it directly. Optional, like `actions`: a cached older build, or a build with no commit,
 *   sends none, and it only ever travels beside `actions`;
 * - `translated`, true when the browser's page translation has rewritten the page (`<html>` carries
 *   `translated-ltr` or `translated-rtl`). A flag only, never the language or any text; it tells a
 *   translation-extension DOM breakage from our own defect (SIGN-40). Optional, and sent only when
 *   true, so every shape above may carry it;
 * - `open` (PDK-144), optional: what a stalled file open looked like, as four closed-list facts
 *   (`size` bucket, whether pdf.js's worker received the file's data (`not_sent` when pdf.js was never handed it), `hidden` tab, `online`). No name, count or text;
 * - `diary` (PDK-146), optional: the last few steps of the page's own file-open path and its signals, as
 *   `code.d` tokens joined by single spaces. `code` is off `STEP_CODES`, `d` one digit bucketing the time since page
 *   load. No name, count, size or text;
 * - `installed` (display-mode standalone), `sw` (a service worker controls the
 *   page), and `age`, how long the page had been open, bucketed. No online
 *   flag: nothing is sent offline, so it would always say true.
 *
 * - `message` (PDK-147), optional: the error's message after `scrubMessage` on the device, one line of
 *   printable ASCII, at most 200 characters. A message is built from whatever the thrower was holding
 *   and has leaked a label or a filename before (FORM-11), so the scrub is best-effort: technical
 *   context only. Dropped, with the report kept, if it does not fit the shape;
 * - `chain` (PDK-147), optional: up to three levels of `error.cause`, each `Name` or `Name: message`
 *   under the same rules.
 * - `before` (PDK-170), optional: up to `MAX_BEFORE` failures this page saw in the ten minutes before, reported or
 *   dropped, oldest first, each `Name@step:band`: the error's name, the step its call site wrote, and how long before
 *   (`under_10s`, `under_1m`, `under_10m`). Page-wide: nothing ties it to a file. A malformed list is left out,
 *   the report kept.
 *
 * The browser posts only to its own origin, so `connect-src 'self'` and the privacy page's sentence about it
 * stay literally true.
 */

// No imports, and none may be added: `api/report.ts` loads this file in the
// deployed function, where Vercel compiles each file on its own and keeps
// import paths as written. A `./x.ts` import here works in every local check
// and fails every request in production (src/site-lib/functionImports.test.js guards it).

export const ERROR_REPORT_PATH = '/api/report';

/**
 * Coarse feature areas. A frame names the line; this only groups them.
 * @testSeam
 */
export const ERROR_AREAS = [
  'pdf_render', // pdf.js page or thumbnail render threw on a document that loaded
  'pdf_tool_run', // a tool's own load, build or export step threw
  'chunk_load', // a lazy chunk of our own failed to import
  'drafts', // the on-device memory space threw where it should have worked
  'handoff', // a cross-tool hand-off write threw
  'fonts', // font coverage or embedding threw
  'redact', // Redact's object, text and saved-file readers
  'sign_export', // Sign's export
  'sign_form_detection', // Sign's on-open field detection
  'uncaught', // window 'error' / 'unhandledrejection' from our own code
] as const;

export type ErrorArea = (typeof ERROR_AREAS)[number];

/** @testSeam */
export const PAGE_AGES = ['under_10s', 'under_1m', 'under_10m', 'over_10m'] as const;
/** @testSeam */
export type PageAge = (typeof PAGE_AGES)[number];

export const MAX_FRAMES = 20;
export const MAX_ACTIONS = 10;

/**
 * What a person can do in a tool, closed on purpose: a name here is the only way an action reaches
 * a report. Generic across tools; a tool maps its handlers to the nearest name.
 */
export const ACTIONS = [
  'add_files', 'replace_file', 'remove_file', 'clear_all', 'open_recent',
  'undo', 'redo', 'reorder', 'sort', 'rotate', 'hide_page', 'delete_page', 'select_pages',
  'change_setting', 'arm_tool', 'place_mark', 'move_mark', 'resize_mark', 'edit_mark', 'delete_mark',
  'draw', 'detect_fields', 'fill_field', 'zoom', 'fullscreen', 'export', 'download', 'share', 'save_to_drive',
] as const;
export type ActionName = (typeof ACTIONS)[number];

/** @testSeam */
export const OPEN_SIZES = ['under_1mb', 'under_10mb', 'under_25mb', 'under_50mb', 'under_100mb', 'under_250mb', 'under_1gb', 'over_1gb'] as const;
/** @testSeam */
export const OPEN_BYTES = ['received', 'not_received', 'not_sent'] as const;
export type OpenSize = (typeof OPEN_SIZES)[number];
export type OpenBytes = (typeof OPEN_BYTES)[number];
export interface OpenFacts { size: OpenSize; bytes: OpenBytes; hidden: 'yes' | 'no'; online: 'yes' | 'no' }

const OPEN_KEYS = ['bytes', 'hidden', 'online', 'size'];
const OPEN_SIZE_SET: ReadonlySet<string> = new Set(OPEN_SIZES);
const OPEN_BYTES_SET: ReadonlySet<string> = new Set(OPEN_BYTES);
const YES_NO: ReadonlySet<string> = new Set(['yes', 'no']);

function parseOpen(value: unknown): OpenFacts | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value).sort();
  if (keys.length !== OPEN_KEYS.length || keys.some((key, i) => key !== OPEN_KEYS[i])) return null;
  const { size, bytes, hidden, online } = value as Record<string, unknown>;
  if (typeof size !== 'string' || !OPEN_SIZE_SET.has(size)) return null;
  if (typeof bytes !== 'string' || !OPEN_BYTES_SET.has(bytes)) return null;
  if (typeof hidden !== 'string' || !YES_NO.has(hidden)) return null;
  if (typeof online !== 'string' || !YES_NO.has(online)) return null;
  return { size, bytes, hidden, online } as OpenFacts;
}

/**
 * The network facts a timed-out wait on one of our code files carries (PDK-170, `codeLoadFacts.ts`), closed on
 * purpose. They ride in a diagnosed error's facts, not in a field of their own, so these lists are their allowlist:
 * - `code_wait`: how the file waited on arrived, or `pending` while it had not (Resource Timing has no entry until
 *   the last byte); `code_from`: the same for the page's other code files, `mixed` or `none` besides;
 * - `code_ttfb`, `code_ms`: that file's response start and duration; `net_rtt`: the browser's round-trip estimate;
 * - `code_kb`: bytes that came over the wire for it, `none` from a cache;
 * - `net_type`, `net_down`: the browser's connection type and bandwidth estimate, where it has one;
 * - `sw_copy`: the offline copy, `installing` while its first download runs. Never a URL, a name or an exact number.
 * @testSeam
 */
export const CODE_SOURCES = ['pending', 'network', 'http_cache', 'sw', 'mixed', 'none'] as const;
/** @testSeam */
export const TIME_BANDS = ['under_100ms', 'under_500ms', 'under_2s', 'under_10s', 'over_10s'] as const;
/** @testSeam */
export const WIRE_BANDS = ['none', 'under_100kb', 'under_1mb', 'over_1mb'] as const;
/** @testSeam */
export const NET_TYPES = ['slow-2g', '2g', '3g', '4g'] as const;
/** @testSeam */
export const DOWN_BANDS = ['under_1mbps', 'under_5mbps', 'under_20mbps', 'over_20mbps'] as const;
/** @testSeam */
export const SW_COPIES = ['installing', 'waiting', 'ready', 'none', 'unknown'] as const;
export type CodeSource = (typeof CODE_SOURCES)[number];
export type SwCopy = (typeof SW_COPIES)[number];

/** What the step diary may say, closed on purpose (PDK-146): a code here is the only way a step reaches a report. */
export const STEP_CODES = [
  'open_new', 'open_saved', 'pdfjs_req', 'pdfjs_ok', 'pdfjs_err', 'doc_req', 'doc_data', 'doc_ok', 'doc_err',
  'open_ok', 'open_stall', 'tab_hidden', 'tab_shown', 'net_off', 'net_on', 'sw_new',
  'mem_low', 'disk_low', 'net_slow', 'sw_waiting',
] as const;
export type StepCode = (typeof STEP_CODES)[number];
export const MAX_STEPS = 20;

/** One digit for time since page load: 0 <1s, 1 <2s, 2 <5s, 3 <10s, 4 <30s, 5 <60s, 6 <5min, 7 later. */
export function stepTimeDigit(ms: number): string {
  if (!(ms >= 0)) return '0';
  const edges = [1000, 2000, 5000, 10_000, 30_000, 60_000, 300_000];
  const index = edges.findIndex((edge) => ms < edge);
  return String(index === -1 ? 7 : index);
}

const STEP_CODE_SET: ReadonlySet<string> = new Set(STEP_CODES);

function validDiary(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const tokens = value.split(' ');
  if (tokens.length > MAX_STEPS) return false;
  return tokens.every((token) => /^[a-z_]+\.[0-7]$/.test(token) && STEP_CODE_SET.has(token.slice(0, -2)));
}

/** @testSeam */
export const MAX_BEFORE = 3;
const BEFORE_ENTRY = /^[A-Za-z][A-Za-z0-9_]{0,63}@[a-z][a-z0-9_]{0,31}:under_(?:10s|1m|10m)$/;

function validBefore(value: unknown): value is string[] {
  return Array.isArray(value) && value.length >= 1 && value.length <= MAX_BEFORE
    && value.every((entry) => typeof entry === 'string' && BEFORE_ENTRY.test(entry));
}

export type ErrorReport = Readonly<{
  build?: string;
  before?: readonly string[];
  diary?: string;
  message?: string;
  chain?: readonly string[];
  translated?: boolean;
  open?: OpenFacts;
  actions: readonly ActionName[];
  area: ErrorArea;
  name: string;
  stack: readonly string[];
  step: string;
  tool: string;
  installed: boolean;
  sw: boolean;
  age: PageAge;
}>;

/** The page facts a report carries, read once per report in the browser. */
export type PageContext = Pick<ErrorReport, 'tool' | 'installed' | 'sw' | 'age' | 'actions' | 'build' | 'translated' | 'open' | 'diary' | 'before'>;

/** The largest body the endpoint accepts. The largest valid report, with every optional field, is under 4KB. */
export const MAX_REPORT_BYTES = 4096;

/**
 * The eight keys an older build sends; the DEBT-31 build adds `actions`, a later one adds `build`.
 * Exactly these three shapes: eight, plus `actions`, plus `actions` and `build`.
 */
const KEYS = ['age', 'area', 'installed', 'name', 'stack', 'step', 'sw', 'tool'];
const KEYS_WITH_ACTIONS = ['actions', ...KEYS].sort();
const KEYS_WITH_BUILD = ['actions', 'build', ...KEYS].sort();
const BUILD = /^[0-9a-f]{7}$/;
const AREAS: ReadonlySet<string> = new Set(ERROR_AREAS);
const AGES: ReadonlySet<string> = new Set(PAGE_AGES);
const ACTION_NAMES: ReadonlySet<string> = new Set(ACTIONS);
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const MAX_CHAIN = 3;
const MESSAGE = /^[\x20-\x7E]{1,200}$/;
const CHAIN_ENTRY = /^[A-Za-z][A-Za-z0-9_]{0,63}(?:: [\x20-\x7E]{1,200})?$/;

function validMessage(value: unknown): value is string {
  return typeof value === 'string' && MESSAGE.test(value);
}

function validChain(value: unknown): value is string[] {
  return Array.isArray(value) && value.length >= 1 && value.length <= MAX_CHAIN
    && value.every((entry) => typeof entry === 'string' && CHAIN_ENTRY.test(entry));
}
const FRAME = /^(?:(?:site|shared)\/)?[A-Za-z0-9_.-]{1,120}\.m?js:\d{1,7}:\d{1,7}$/;
const STEP = /^[a-z][a-z0-9_]{0,31}$/;
/** Lowercase path segments, each closed by a slash: `/`, `/sign/`, `/he/sign/`. */
const TOOL = /^\/(?:[a-z0-9-]{1,40}\/){0,3}$/;

/**
 * Accepts exactly these fields, each in its own shape, and nothing else: eight keys (an older build,
 * no `actions`, stored as `[]`), nine (with `actions`) or ten (with `actions` and `build`). A report
 * without `build` parses with no `build` key at all.
 * Run on both sides: the browser never sends what this rejects, and the
 * endpoint never stores it.
 */
export function parseErrorReport(value: unknown): ErrorReport | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value).filter((key) => key !== 'translated' && key !== 'open' && key !== 'diary' && key !== 'message' && key !== 'chain' && key !== 'before').sort();
  const expected = 'build' in value ? KEYS_WITH_BUILD : 'actions' in value ? KEYS_WITH_ACTIONS : KEYS;
  if (keys.length !== expected.length || keys.some((key, i) => key !== expected[i])) return null;
  if ('translated' in value && typeof value.translated !== 'boolean') return null;
  if ('diary' in value && !validDiary(value.diary)) return null;
  const open = 'open' in value ? parseOpen(value.open) : undefined;
  if (open === null) return null;
  const { actions, build, area, name, stack, step, tool, installed, sw, age } = value as Record<string, unknown>;
  if (typeof area !== 'string' || !AREAS.has(area)) return null;
  if (typeof name !== 'string' || !NAME.test(name)) return null;
  if (!Array.isArray(stack) || stack.length < 1 || stack.length > MAX_FRAMES) return null;
  if (!stack.every((frame) => typeof frame === 'string' && FRAME.test(frame))) return null;
  if (typeof step !== 'string' || !STEP.test(step)) return null;
  if (typeof tool !== 'string' || !TOOL.test(tool)) return null;
  if (typeof installed !== 'boolean' || typeof sw !== 'boolean') return null;
  if (typeof age !== 'string' || !AGES.has(age)) return null;
  const trail = actions === undefined && !('actions' in value) ? [] : actions;
  if (!Array.isArray(trail) || trail.length > MAX_ACTIONS) return null;
  if (!trail.every((action) => typeof action === 'string' && ACTION_NAMES.has(action))) return null;
  if ('build' in value && (typeof build !== 'string' || !BUILD.test(build))) return null;
  return Object.freeze({
    ...('build' in value ? { build: build as string } : {}),
    ...('translated' in value ? { translated: value.translated as boolean } : {}),
    ...(open ? { open: Object.freeze(open) } : {}),
    ...('diary' in value ? { diary: value.diary as string } : {}),
    ...('message' in value && validMessage(value.message) ? { message: value.message } : {}),
    ...('chain' in value && validChain(value.chain) ? { chain: Object.freeze([...value.chain]) } : {}),
    ...('before' in value && validBefore(value.before) ? { before: Object.freeze([...value.before]) } : {}),
    actions: Object.freeze([...trail] as ActionName[]),
    area: area as ErrorArea,
    name,
    stack: Object.freeze([...stack] as string[]),
    step,
    tool,
    installed,
    sw,
    age: age as PageAge,
  });
}

/** Buckets `performance.now()`. Pure, so both sides and the tests share it. */
export function pageAge(ms: number): PageAge {
  if (!(ms >= 0) || ms < 10_000) return 'under_10s';
  if (ms < 60_000) return 'under_1m';
  if (ms < 600_000) return 'under_10m';
  return 'over_10m';
}

/**
 * A drop record (DEBT-44): what the browser sends instead of a report it will not send, so a counted
 * failure always leaves a trace. A Redact export failed five times on 10 Oct 2026 with no report at
 * all, and nothing could say why. Same privacy bar as a report, smaller: no stack, no message, no
 * page facts beyond `build`; every value an identifier our code wrote or an entry on a closed list.
 * - `reason`: why no report went: not an `Error` (`non_error`), no frame inside `/_astro/`, `/site/` or `/shared/`
 *   (`no_frame`), a name on `IGNORED_NAMES` (`ignored`), pdf-lib's encrypted-file error
 *   (`encrypted`), or a report `parseErrorReport` refused (`invalid`);
 * - `type`: what was thrown, coarsely: a built-in error class, `custom` for any other `Error`
 *   subclass, or the `typeof` of anything that is not an `Error`;
 * - `name`: only when the error's name is on `DROP_NAMES`, so a minified or invented name never travels;
 * - `cause` (DEBT-57): what the message says happened, matched on the device into `DROP_CAUSES`, so the
 *   message itself never travels. A TypeError with no frame of ours on an iPhone could have been a chunk
 *   that did not load or a file that could not be read, and nothing in the record told them apart;
 * - `chunk` (PDK-158): on a `chunk_load` drop, the bare file name of our script that failed to load, read on the device from the error's URL or the page's resource timing; never a URL or path;
 * - `area`, `step`, `build`: as in a report.
 * A deduplicated or capped report is not a drop: its cause already travelled.
 * @testSeam
 */
export const DROP_REASONS = ['non_error', 'no_frame', 'ignored', 'encrypted', 'invalid'] as const;
/** @testSeam */
export type DropReason = (typeof DROP_REASONS)[number];

/**
 * What an `Error`'s message says happened: a script chunk or a request that did not load, a file the browser could not read, memory, a SyntaxError of any kind (a script that would not parse: markup served as code or cut off; JSON.parse and selector errors land here too), or none of these.
 * @testSeam
 */
export const DROP_CAUSES = ['module_load', 'network', 'file_read', 'memory', 'parse_html', 'parse_truncated', 'parse_other', 'other'] as const;
export type DropCause = (typeof DROP_CAUSES)[number];

/** @testSeam */
export const DROP_TYPES = [
  'Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError', 'EvalError',
  'AggregateError', 'DOMException', 'custom',
  'string', 'number', 'bigint', 'boolean', 'symbol', 'undefined', 'object', 'function', 'null',
] as const;
export type DropType = (typeof DROP_TYPES)[number];

/**
 * Failures of the environment or of the person's own file, never of our code: a cancelled
 * operation, blocked storage, a refused permission, an encrypted PDF. A limit of the device (full storage, no memory,
 * a stall) is not here: the person is stuck, so it is reported (owner, 2026-12-20, PDK-162).
 * `errorReport.ts` drops a report for these names (as reason `ignored`).
 */
export const IGNORED_NAMES = [
  'AbortError',
  'NotAllowedError',
  'SecurityError',
  'PasswordException',
  // pdf.js: a failed range request, and a render or load cancelled because the person moved on.
  // A damaged file (InvalidPDFException, MissingPDFException, FormatError) is deliberately not
  // here: a valid file the parser cannot read looks identical to a broken one, and the only way
  // to tell them apart is to see the report.
  'UnexpectedResponseException',
  'RenderingCancelledException',
  'AbortException',
] as const;

/** Names a drop record may carry: the ignored ones, pdf-lib's encrypted error and the common DOMException names. */
export const DROP_NAMES = [
  ...IGNORED_NAMES,
  'QuotaExceededError',
  'InvalidPDFException', 'MissingPDFException', 'FormatError',
  'EncryptedPDFError',
  'NotReadableError', 'NotFoundError', 'NotSupportedError', 'InvalidStateError', 'InvalidAccessError',
  'DataCloneError', 'DataError', 'NetworkError', 'TimeoutError', 'OperationError', 'UnknownError',
  'EncodingError', 'TransactionInactiveError', 'ReadOnlyError', 'VersionError', 'ConstraintError',
] as const;

export type DropRecord = Readonly<{
  kind: 'dropped';
  area: ErrorArea;
  step: string;
  reason: DropReason;
  type: DropType;
  name?: string;
  build?: string;
  cause?: DropCause;
  chunk?: string;
}>;

const DROP_KEYS: ReadonlySet<string> = new Set(['kind', 'area', 'step', 'reason', 'type', 'name', 'build', 'cause', 'chunk']);
/** Our own script file's bare name (PDK-158): never a path or URL, so nothing personal can ride along. */
const CHUNK_FILE = /^[A-Za-z0-9_.-]{1,120}\.m?js$/;
const DROP_CAUSE_SET: ReadonlySet<string> = new Set(DROP_CAUSES);
const DROP_REASON_SET: ReadonlySet<string> = new Set(DROP_REASONS);
const DROP_TYPE_SET: ReadonlySet<string> = new Set(DROP_TYPES);
const DROP_NAME_SET: ReadonlySet<string> = new Set(DROP_NAMES);

/**
 * Accepts exactly a drop record: the five required keys, optional `name`, `build`, `cause`, and `chunk`, nothing else.
 * Run on both sides, like `parseErrorReport`.
 */
export function parseDropRecord(value: unknown): DropRecord | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  if (!Object.keys(value).every((key) => DROP_KEYS.has(key))) return null;
  const { kind, area, step, reason, type, name, build, cause, chunk } = value as Record<string, unknown>;
  if (kind !== 'dropped') return null;
  if (typeof area !== 'string' || !AREAS.has(area)) return null;
  if (typeof step !== 'string' || !STEP.test(step)) return null;
  if (typeof reason !== 'string' || !DROP_REASON_SET.has(reason)) return null;
  if (typeof type !== 'string' || !DROP_TYPE_SET.has(type)) return null;
  if ('name' in value && (typeof name !== 'string' || !DROP_NAME_SET.has(name))) return null;
  if ('build' in value && (typeof build !== 'string' || !BUILD.test(build))) return null;
  if ('cause' in value && (typeof cause !== 'string' || !DROP_CAUSE_SET.has(cause))) return null;
  if ('chunk' in value && (typeof chunk !== 'string' || !CHUNK_FILE.test(chunk))) return null;
  return Object.freeze({
    kind: 'dropped' as const,
    area: area as ErrorArea,
    step,
    reason: reason as DropReason,
    type: type as DropType,
    ...('name' in value ? { name: name as string } : {}),
    ...('build' in value ? { build: build as string } : {}),
    ...('cause' in value ? { cause: cause as DropCause } : {}),
    ...('chunk' in value ? { chunk: chunk as string } : {}),
  });
}

/**
 * The counter field a drop record is stored under; an absent `name`, `build`, `cause`, or `chunk` reads `-`.
 * `cause` comes after the engine (DEBT-57), so fields stored before it keep their first seven parts.
 */
export function dropRecordField(record: DropRecord, engine: string): string {
  const { area, step, reason, type, name, build, cause, chunk } = record;
  return `${area}|${step}|${reason}|${type}|${name ?? '-'}|${build ?? '-'}|${engine}|${cause ?? '-'}|${chunk ?? '-'}`;
}
