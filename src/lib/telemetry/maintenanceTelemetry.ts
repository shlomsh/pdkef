/**
 * Anonymous maintenance telemetry boundary.
 *
 * This module is deliberately the only place feature code may describe a
 * maintenance event. Callers cannot add arbitrary fields: PDF bytes, names,
 * text, signatures, IDs, URLs, and exception messages do not fit this schema.
 * The configured transport is optional and best-effort, so editing and export
 * continue unchanged when a browser is offline or a beacon fails. Events travel
 * to our own `/api/report`, never to a third party.
 */

import { sendToSink } from './analyticsSink.ts';
import { sendBeacon } from './errorReport';
import { isAbortError } from '../output/abort.js';
import type { ToolId } from '../app/toolIds';
import {
  parseMaintenanceEvent,
} from './maintenanceEventSchema';
import type {
  ExportDurationBucket,
  ExportErrorCode,
  FieldCountBucket,
  PageKind,
  FormDetectionMissing,
  PageTreeRoots,
  PageTreeShape,
  MaintenanceEvent,
  ScanCheckOutcome,
} from './maintenanceEventSchema';

// The event shapes live in the import-free schema the endpoint shares (DEBT-27).
export {
  parseMaintenanceEvent,
  type ExportDurationBucket,
  type ExportErrorCode,
  type FieldCountBucket,
  type MaintenanceEvent,
} from './maintenanceEventSchema';

/** The only transport shape approved for this client-side boundary. */
type MaintenanceTransport = (event: MaintenanceEvent) => void;

function bucketDuration(durationMs: number): ExportDurationBucket {
  if (!Number.isFinite(durationMs) || durationMs < 0) return '30s_or_more';
  if (durationMs < 1_000) return 'under_1s';
  if (durationMs < 5_000) return 'under_5s';
  if (durationMs < 30_000) return 'under_30s';
  return '30s_or_more';
}

/**
 * The comparison is intentionally against a small fixed list. We never retain
 * or emit `error.name`, `error.message`, a stack, or any custom error fields.
 * @testSeam
 */
export function classifyExportError(error: unknown): ExportErrorCode {
  if (error instanceof Error) {
    if (error.name === 'UnrepresentableTextError') return 'unsupported_text';
    if (isAbortError(error)) return 'cancelled';
    if (error.name === 'InvalidPDFException' || error.name === 'InvalidPdfError') return 'invalid_document';
  }
  return 'processing_failed';
}

export function signExportSucceeded(durationMs: number): MaintenanceEvent {
  return Object.freeze({
    name: 'sign_export',
    properties: Object.freeze({ outcome: 'success', duration_bucket: bucketDuration(durationMs) }),
  });
}

export function signExportFailed(durationMs: number, error: unknown): MaintenanceEvent {
  return Object.freeze({
    name: 'sign_export',
    properties: Object.freeze({
      outcome: 'failure',
      duration_bucket: bucketDuration(durationMs),
      error_code: classifyExportError(error),
    }),
  });
}

function bucketFieldCount(fieldCount: number): FieldCountBucket {
  if (!Number.isFinite(fieldCount) || fieldCount <= 0) return 'none';
  if (fieldCount <= 5) return 'one_to_five';
  if (fieldCount <= 20) return 'six_to_twenty';
  return 'over_twenty';
}

/**
 * One event per document opened in Sign, when the field walk finishes.
 *
 * It exists because "detection threw" and "this PDF has nothing detectable"
 * were indistinguishable from outside for as long as the feature has shipped,
 * and a total failure once survived a green build unnoticed (see
 * `useFormFieldRegions.wiring.test.js`). The count is bucketed and nothing
 * else about the document travels: no label, no filename, no page count, no
 * bytes.
 */
export function signFormDetectionCompleted(fieldCount: number, pageKind?: PageKind): MaintenanceEvent {
  return Object.freeze({
    name: 'sign_form_detection',
    properties: Object.freeze({
      outcome: 'success',
      field_count_bucket: bucketFieldCount(fieldCount),
      ...(pageKind ? { page_kind: pageKind } : {}),
    }),
  });
}

export function signFormDetectionFailed(error: unknown): MaintenanceEvent {
  return Object.freeze({
    name: 'sign_form_detection',
    properties: Object.freeze({ outcome: 'failure', error_code: classifyExportError(error) }),
  });
}

/**
 * The detector's own chunks never loaded. Reported apart from every other
 * failure because it is not a failure of the detection at all: it is a
 * browser still being served a shell from before a deploy, which turns a
 * working detector into a permanent, invisible "no fields in this PDF". A
 * rate here is the only way that shows up as anything.
 */
/**
 * The run never happened: the bytes, the page count or the pdf.js document
 * were not all there when the effect ran, and it returned early. Worth its
 * own code because it is the only outcome with no exception behind it, so a
 * rate here is the only way it is visible in aggregate at all. `missing` says
 * which input was absent, off a closed list; left out when it is not known.
 */
export function signFormDetectionNotStarted(missing?: FormDetectionMissing): MaintenanceEvent {
  return Object.freeze({
    name: 'sign_form_detection',
    properties: Object.freeze({ outcome: 'failure', error_code: 'not_started', ...(missing ? { missing } : {}) }),
  });
}

export function signFormDetectionUnavailable(): MaintenanceEvent {
  return Object.freeze({
    name: 'sign_form_detection',
    properties: Object.freeze({ outcome: 'failure', error_code: 'modules_unavailable' }),
  });
}

/**
 * A PDF's page list was rebuilt from its surviving page tree (DEBT-54). Only
 * one root can be adopted, so `roots` is always 'one'. The shape and the root
 * count are structure facts decided on the device, never document content; the
 * tool is the page it ran on, when it ran on a tool's page (DEBT-55).
 */
export function pdfPageTreeRepaired(shape: PageTreeShape, tool?: ToolId): MaintenanceEvent {
  return Object.freeze({
    name: 'pdf_page_tree',
    properties: Object.freeze({ outcome: 'repaired', shape, roots: 'one', ...(tool && { tool }) }),
  });
}

/** The page list could not be rebuilt: no root to adopt, or several to choose between. */
export function pdfPageTreeFailed(shape: PageTreeShape, roots: PageTreeRoots, tool?: ToolId): MaintenanceEvent {
  return Object.freeze({
    name: 'pdf_page_tree',
    properties: Object.freeze({ outcome: 'failed', shape, roots, ...(tool && { tool }) }),
  });
}

/** A live camera photo's long edge as a bucket (SCAN-16). The size of the picture, never anything in it. */
export function scanCameraPhoto(width: number, height: number): MaintenanceEvent {
  const edge = Math.max(width, height);
  const long_edge = edge < 2000 ? 'under_2000' : edge < 3000 ? 'under_3000' : '3000_or_more';
  return Object.freeze({ name: 'scan_camera_photo', properties: Object.freeze({ outcome: 'taken', long_edge }) });
}

/** What Highlight's scan check made of an opened file (PE-06): the verdict and nothing from the file. */
export function highlightScanCheck(outcome: ScanCheckOutcome): MaintenanceEvent {
  return Object.freeze({ name: 'highlight_scan_check', properties: Object.freeze({ outcome }) });
}

function browserIsOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Records an already-sanitized event. It never uses fetch, queues nothing on
 * disk, and deliberately swallows transport failures. Returning false only
 * communicates that no attempt was made or the attempt failed; callers must
 * not change their product flow based on it.
 */
export function reportMaintenanceEvent(
  event: MaintenanceEvent,
  transport: MaintenanceTransport | undefined,
): boolean {
  if (!transport || browserIsOffline()) return false;
  try {
    transport(event);
    return true;
  } catch {
    // expected: telemetry must never break a tool, a failed transport reports false
    return false;
  }
}

/** @testSeam */
export const MAX_EVENTS_PER_PAGE = 20;

let eventsSent = 0;

/** @testSeam */
export function resetMaintenanceEventsForTests(): void {
  eventsSent = 0;
}

/**
 * Sends the event to our own `/api/report` by beacon (Vercel Hobby drops custom
 * events). The event is re-parsed against the shared schema first, so a forged
 * extra property never leaves the browser; at most `MAX_EVENTS_PER_PAGE` per page.
 */
export const beaconMaintenanceTransport: MaintenanceTransport = (event) => {
  const parsed = parseMaintenanceEvent(event);
  if (!parsed || eventsSent >= MAX_EVENTS_PER_PAGE) return;
  if (sendBeacon(parsed)) {
    eventsSent++;
    sendToSink(parsed);
  }
};

interface AnalyticsBeforeSendEvent {
  type: 'pageview' | 'event';
  url: string;
}

/**
 * Vercel's beforeSend hook requires an absolute http(s) URL. Preserve its
 * origin and pathname, but remove query strings and fragments, which can hold
 * private document details.
 */
export function sanitizeAnalyticsEvent<T extends AnalyticsBeforeSendEvent>(event: T): T {
  try {
    const parsed = new URL(event.url, 'https://pdkef.com');
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { ...event, url: new URL(parsed.pathname || '/', parsed.origin).href };
    }
  } catch {
    // expected: Use the safe fallback below.
  }
  return { ...event, url: 'https://pdkef.com/' };
}
