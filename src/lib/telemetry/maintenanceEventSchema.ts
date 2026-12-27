/**
 * Maintenance events on the wire (DEBT-27, folded in from DEBT-24; Sign's two
 * and the PDF page-tree repair, DEBT-54): the one schema for what the browser
 * sends to the analytics address. Never to `/api/report` (PDK-150).
 *
 * Why here and not Vercel Analytics: Hobby has no custom events, so
 * `window.va('event', ...)` was dropped on Vercel's side, and two of the four
 * ways Sign ends with no fields (`not_started`, `modules_unavailable`) throw
 * nothing, so no error report can ever show them. These counts are the only
 * place they are visible.
 *
 * What travels is exactly the event `maintenanceTelemetry.ts` already builds,
 * `{name, properties}`, every value off a closed list below. No duration on a
 * detection, no count, no message, nothing from a document.
 */

import { TOOL_IDS, type ToolId } from '../app/toolIds.js';

/** @testSeam */
export const EXPORT_DURATION_BUCKETS = ['under_1s', 'under_5s', 'under_30s', '30s_or_more'] as const;
export type ExportDurationBucket = (typeof EXPORT_DURATION_BUCKETS)[number];

/** @testSeam */
export const EXPORT_ERROR_CODES = ['unsupported_text', 'cancelled', 'invalid_document', 'processing_failed'] as const;
export type ExportErrorCode = (typeof EXPORT_ERROR_CODES)[number];

/**
 * How many form fields the on-open detector published, coarsely (FORM-11): the
 * question is "does detection come back empty in the wild", and a bucket
 * answers it without a number specific enough to characterise a document.
 * @testSeam
 */
export const FIELD_COUNT_BUCKETS = ['none', 'one_to_five', 'six_to_twenty', 'over_twenty'] as const;
export type FieldCountBucket = (typeof FIELD_COUNT_BUCKETS)[number];

/**
 * What page 1 of an opened document is made of (FORM-35): a text layer, line or
 * box ink, only an image, or none of these. Decided on the device from what
 * detection already reads; it answers how often Sign opens scans, and is never
 * document content.
 * @testSeam
 */
export const PAGE_KINDS = ['text', 'vector', 'image', 'none'] as const;
export type PageKind = (typeof PAGE_KINDS)[number];

/**
 * Why a detection run produced nothing. `modules_unavailable` is a browser
 * holding a cached shell from before a deploy; `not_started` is the run never
 * happening because its inputs were not there. Every other failure reuses the
 * export list, so there is one vocabulary to review, not two that drift.
 * @testSeam
 */
export const FORM_DETECTION_ERROR_CODES = [...EXPORT_ERROR_CODES, 'modules_unavailable', 'not_started'] as const;
type FormDetectionErrorCode = (typeof FORM_DETECTION_ERROR_CODES)[number];

/**
 * Which of a detection run's three inputs (the bytes, the page count, the
 * pdf.js document) were missing when it never started: one of them, or
 * `several` when more than one was. Sent only with `not_started`; never
 * document content.
 * @testSeam
 */
export const FORM_DETECTION_MISSING = ['document', 'pages', 'bytes', 'several'] as const;
export type FormDetectionMissing = (typeof FORM_DETECTION_MISSING)[number];

/**
 * A PDF whose page list could not be read as written (DEBT-54), one event per
 * such failure. `shape` is what the catalog's /Pages was: it had no key, it
 * pointed at an object the parser does not hold, or at something that is not a
 * dictionary. `roots` is how many /Type /Pages dictionaries with no /Parent
 * survived in the file: none, one (the repair has a page tree to adopt) or
 * several. `outcome` says whether the repair produced a usable page list. All of
 * it is decided on the device from the file's structure and is never document
 * content, like `page_kind`.
 * @testSeam
 */
export const PAGE_TREE_OUTCOMES = ['repaired', 'failed'] as const;
/** @testSeam */
export const PAGE_TREE_SHAPES = ['no_pages_key', 'pages_ref_missing', 'pages_wrong_type'] as const;
export type PageTreeShape = (typeof PAGE_TREE_SHAPES)[number];
/** @testSeam */
export const PAGE_TREE_ROOTS = ['none', 'one', 'several'] as const;
export type PageTreeRoots = (typeof PAGE_TREE_ROOTS)[number];

/**
 * Why a service worker did not install or finish its precache (MEM-24). The
 * worker records one of these in Cache Storage and the page reports it once per
 * build, so a worker that fails silently becomes a count. A code and a bucket,
 * nothing from the device, no URL.
 * @testSeam
 */
export const SW_INSTALL_REASONS = [
  'other_build',
  'manifest_unreadable',
  'storage',
  'root_unreachable',
  'root_mismatch',
  'files_missed',
] as const;
type SwInstallReason = (typeof SW_INSTALL_REASONS)[number];

/** How many precache files were missed: `0` for an install failure. @testSeam */
export const SW_INSTALL_MISSED_BUCKETS = ['0', '1', '2-5', '6-20', '21+'] as const;
type SwInstallMissedBucket = (typeof SW_INSTALL_MISSED_BUCKETS)[number];

/**
 * How big a photo the live camera took (SCAN-16), by its long edge. On an iPhone the
 * photo follows the stream, so this says whether phones get a full photo and how often
 * a slow one stepped down. A size bucket, nothing from the page.
 */
const SCAN_PHOTO_EDGE_BUCKETS = ['under_2000', 'under_3000', '3000_or_more'] as const;
type ScanPhotoEdgeBucket = (typeof SCAN_PHOTO_EDGE_BUCKETS)[number];

/**
 * PDK-287: a person offline asked for a page the device does not have. `answer` is what they got: the home
 * page, the browser's own offline page, or a hand-off held where it was. `page` is a tool, `home` or `other`,
 * never a path; `build` is the public commit of the pages the device held.
 */
const DEAD_END_ANSWERS = ['home', 'error', 'held_back'] as const;
const DEAD_END_PAGES: readonly string[] = [...TOOL_IDS, 'home', 'other'];

type OfflineDeadEndProperties = Readonly<{
  page: ToolId | 'home' | 'other';
  answer: (typeof DEAD_END_ANSWERS)[number];
  build?: string;
}>;

type ScanCameraPhotoProperties = Readonly<{ outcome: 'taken'; long_edge: ScanPhotoEdgeBucket }>;

/**
 * What Highlight's on-open scan check made of the file (PE-06): the one reason it is crooked, or that it
 * is not. A verdict from a closed list, never a page, a count or a name.
 */
const SCAN_CHECK_OUTCOMES = ['sideways', 'spread', 'lean', 'bent', 'straight'] as const;
export type ScanCheckOutcome = (typeof SCAN_CHECK_OUTCOMES)[number];

type HighlightScanCheckProperties = Readonly<{ outcome: ScanCheckOutcome }>;

type SwInstallProperties = Readonly<{
  outcome: 'failure';
  reason: SwInstallReason;
  missed: SwInstallMissedBucket;
}>;

type PdfPageTreeProperties = Readonly<{
  outcome: 'repaired' | 'failed';
  shape: PageTreeShape;
  roots: PageTreeRoots;
  /** The tool whose page it ran on (DEBT-55); absent off a tool page and from builds before it. */
  tool?: ToolId;
}>;

type SignExportProperties =
  | Readonly<{ outcome: 'success'; duration_bucket: ExportDurationBucket }>
  | Readonly<{ outcome: 'failure'; duration_bucket: ExportDurationBucket; error_code: ExportErrorCode }>;

/** The detection walk's outcome. No duration: it is not a performance question. */
type FormDetectionProperties =
  | Readonly<{ outcome: 'success'; field_count_bucket: FieldCountBucket; page_kind?: PageKind }>
  | Readonly<{ outcome: 'failure'; error_code: FormDetectionErrorCode; missing?: FormDetectionMissing }>;

/**
 * Keyed on the name, so `sign_export` cannot be handed a field count and have
 * the compiler agree.
 */
export type MaintenanceEvent =
  | Readonly<{ name: 'sign_export'; properties: SignExportProperties }>
  | Readonly<{ name: 'sign_form_detection'; properties: FormDetectionProperties }>
  | Readonly<{ name: 'pdf_page_tree'; properties: PdfPageTreeProperties }>
  | Readonly<{ name: 'sw_install'; properties: SwInstallProperties }>
  | Readonly<{ name: 'scan_camera_photo'; properties: ScanCameraPhotoProperties }>
  | Readonly<{ name: 'highlight_scan_check'; properties: HighlightScanCheckProperties }>
  | Readonly<{ name: 'offline_dead_end'; properties: OfflineDeadEndProperties }>;

const has = (list: readonly string[], value: unknown): value is string =>
  typeof value === 'string' && list.includes(value);

function exactKeys(value: object, keys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const wanted = [...keys].sort();
  return actual.length === wanted.length && actual.every((key, i) => key === wanted[i]);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseExport(p: Record<string, unknown>): SignExportProperties | null {
  if (!has(EXPORT_DURATION_BUCKETS, p.duration_bucket)) return null;
  const duration_bucket = p.duration_bucket as ExportDurationBucket;
  if (p.outcome === 'success' && exactKeys(p, ['outcome', 'duration_bucket'])) {
    return Object.freeze({ outcome: 'success', duration_bucket });
  }
  if (p.outcome === 'failure' && exactKeys(p, ['outcome', 'duration_bucket', 'error_code'])) {
    if (!has(EXPORT_ERROR_CODES, p.error_code)) return null;
    return Object.freeze({ outcome: 'failure', duration_bucket, error_code: p.error_code as ExportErrorCode });
  }
  return null;
}

function parseDetection(p: Record<string, unknown>): FormDetectionProperties | null {
  if (p.outcome === 'success' && exactKeys(p, ['outcome', 'field_count_bucket'])) {
    if (!has(FIELD_COUNT_BUCKETS, p.field_count_bucket)) return null;
    return Object.freeze({ outcome: 'success', field_count_bucket: p.field_count_bucket as FieldCountBucket });
  }
  if (p.outcome === 'success' && exactKeys(p, ['outcome', 'field_count_bucket', 'page_kind'])) {
    if (!has(FIELD_COUNT_BUCKETS, p.field_count_bucket) || !has(PAGE_KINDS, p.page_kind)) return null;
    return Object.freeze({
      outcome: 'success',
      field_count_bucket: p.field_count_bucket as FieldCountBucket,
      page_kind: p.page_kind as PageKind,
    });
  }
  if (p.outcome === 'failure' && exactKeys(p, ['outcome', 'error_code'])) {
    if (!has(FORM_DETECTION_ERROR_CODES, p.error_code)) return null;
    return Object.freeze({ outcome: 'failure', error_code: p.error_code as FormDetectionErrorCode });
  }
  if (p.outcome === 'failure' && p.error_code === 'not_started' && exactKeys(p, ['outcome', 'error_code', 'missing'])) {
    if (!has(FORM_DETECTION_MISSING, p.missing)) return null;
    return Object.freeze({ outcome: 'failure', error_code: 'not_started', missing: p.missing as FormDetectionMissing });
  }
  return null;
}

function parsePageTree(p: Record<string, unknown>): PdfPageTreeProperties | null {
  const keys = ['outcome', 'shape', 'roots'];
  if (!exactKeys(p, 'tool' in p ? [...keys, 'tool'] : keys)) return null;
  if (!has(PAGE_TREE_OUTCOMES, p.outcome) || !has(PAGE_TREE_SHAPES, p.shape) || !has(PAGE_TREE_ROOTS, p.roots)) return null;
  if ('tool' in p && !has(TOOL_IDS, p.tool)) return null;
  return Object.freeze({
    outcome: p.outcome as PdfPageTreeProperties['outcome'],
    shape: p.shape as PageTreeShape,
    roots: p.roots as PageTreeRoots,
    ...('tool' in p ? { tool: p.tool as ToolId } : {}),
  });
}

function parseSwInstall(p: Record<string, unknown>): SwInstallProperties | null {
  if (!exactKeys(p, ['outcome', 'reason', 'missed']) || p.outcome !== 'failure') return null;
  if (!has(SW_INSTALL_REASONS, p.reason) || !has(SW_INSTALL_MISSED_BUCKETS, p.missed)) return null;
  return Object.freeze({
    outcome: 'failure',
    reason: p.reason as SwInstallReason,
    missed: p.missed as SwInstallMissedBucket,
  });
}

function parseScanCameraPhoto(p: Record<string, unknown>): ScanCameraPhotoProperties | null {
  if (!exactKeys(p, ['outcome', 'long_edge']) || p.outcome !== 'taken') return null;
  if (!has(SCAN_PHOTO_EDGE_BUCKETS, p.long_edge)) return null;
  return Object.freeze({ outcome: 'taken', long_edge: p.long_edge as ScanPhotoEdgeBucket });
}

function parseHighlightScanCheck(p: Record<string, unknown>): HighlightScanCheckProperties | null {
  if (!exactKeys(p, ['outcome']) || !has(SCAN_CHECK_OUTCOMES, p.outcome)) return null;
  return Object.freeze({ outcome: p.outcome as ScanCheckOutcome });
}

function parseOfflineDeadEnd(p: Record<string, unknown>): OfflineDeadEndProperties | null {
  if (!exactKeys(p, 'build' in p ? ['page', 'answer', 'build'] : ['page', 'answer'])) return null;
  if (!has(DEAD_END_PAGES, p.page) || !has(DEAD_END_ANSWERS, p.answer)) return null;
  if ('build' in p && !(typeof p.build === 'string' && /^[0-9a-f]{7}$/.test(p.build))) return null;
  return Object.freeze({ ...p }) as OfflineDeadEndProperties;
}

/**
 * Accepts exactly `{name, properties}` with the property set that name and
 * outcome allow, every value off its list, and nothing else.
 */
export function parseMaintenanceEvent(value: unknown): MaintenanceEvent | null {
  if (!isPlainObject(value) || !exactKeys(value, ['name', 'properties'])) return null;
  const { name, properties } = value;
  if (!isPlainObject(properties)) return null;
  if (name === 'sign_export') {
    const parsed = parseExport(properties);
    return parsed && Object.freeze({ name, properties: parsed });
  }
  if (name === 'sign_form_detection') {
    const parsed = parseDetection(properties);
    return parsed && Object.freeze({ name, properties: parsed });
  }
  if (name === 'pdf_page_tree') {
    const parsed = parsePageTree(properties);
    return parsed && Object.freeze({ name, properties: parsed });
  }
  if (name === 'sw_install') {
    const parsed = parseSwInstall(properties);
    return parsed && Object.freeze({ name, properties: parsed });
  }
  if (name === 'scan_camera_photo') {
    const parsed = parseScanCameraPhoto(properties);
    return parsed && Object.freeze({ name, properties: parsed });
  }
  if (name === 'highlight_scan_check') {
    const parsed = parseHighlightScanCheck(properties);
    return parsed && Object.freeze({ name, properties: parsed });
  }
  if (name === 'offline_dead_end') {
    const parsed = parseOfflineDeadEnd(properties);
    return parsed && Object.freeze({ name, properties: parsed });
  }
  return null;
}
