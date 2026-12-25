import { getPdfjs } from '../adapters/pdf/pdfjsLoader.js';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { classifyPdfOpen } from '#lib/pdf/pdfEncryption.ts';
import { isOfflineEngineFailure } from '#lib/pdf/offlineEngineFailure.ts';
import { handOffChunkFailure } from '#lib/app/chunkFailureHandoff.ts';
import { hasChunkLoadFailure } from '#lib/app/chunkLoadFailure.ts';
import { errorName } from '#lib/telemetry/errorIdentity.ts';
import { recordStep } from '#lib/telemetry/stepDiary.ts';
import { disposePdfHandle } from './disposePdfHandle.ts';
import { watchOpen } from './openFacts.ts';
import { watchReader } from './stallFacts.ts';
import { codeLoadFacts } from '#lib/telemetry/codeLoadFacts.ts';
import type { Facts } from '#lib/telemetry/diagnosedError.ts';
import { visibleTimeout } from '#lib/telemetry/watchdog.ts';
import { PdfjsImportFailed, PdfOpenTimedOut } from '#lib/pdf/pdfErrors.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import { isOutOfMemory, outOfMemoryLine } from '#lib/telemetry/outOfMemory.ts';
import { editorName } from './editorName.ts';
import { slowOpenReason, type SlowOpen } from '#lib/pdf/slowOpen.ts';

/** How long an editor open may take before the page says why it is slow, and we hear of it (PDK-140, PDK-144). */
const OPEN_LIMIT_MS = 20_000;

type LoadStatus = 'loading' | 'editing' | 'error';

/**
 * LOC-16: loadPdf.ts is shared by Sign and Redact, each with its own
 * catalogue, so this takes its own small, locally-typed message overrides
 * rather than either whole catalogue - every field defaults to the exact
 * English string this module always rendered. PdfSignTool.tsx sources its overrides from SignMessages's
 * `pdfLoad*`/`pdfRestoredTemplate`/`pdfLoadedTemplate` keys, Redact from
 * RedactMessages's (tools/redact/lib/sessionMessages.ts).
 */
export interface PdfLoadMessages {
  loadFailed?: string;
  restoredTemplate?: string;
  loadedTemplate?: string;
  /** MEM-44: the PDF engine could not be fetched and there is no connection; the file is fine. */
  offlineNotReady?: string;
  /** PDK-177: the PDF engine did not load online, and the reload path did not take it; the file is fine. */
  readerNotLoaded?: string;
  /** PDK-163: the browser ran out of memory opening the file. */
  outOfMemory?: string;
  /** PDK-253: the file is protected in a way pdf.js cannot open, password or not. */
  unknownProtection?: string;
  /** PDK-253: the picked replacement ('{name}') could not be read; the open document ('{open}') stays. */
  replacementGone?: string;
  /** After it, or after another reason: the document that stays. */
  stillOpen?: string;
  /** PDK-253: after a replacement that did not open: where the document it replaced ('{name}') is. */
  replacedKept?: string;
}

/** Why a load failed, where the card needs more than the status (MEM-44, PDK-177, PDK-163). */
export type LoadFailure = 'offline-not-ready' | 'reader-not-loaded' | 'out-of-memory' | 'unknown-protection';

const englishPdfLoadMessages: Required<PdfLoadMessages> = {
  loadFailed: 'Failed to load PDF file.',
  restoredTemplate: 'Restored your last draft of "{name}".',
  loadedTemplate: 'Loaded PDF "{name}" with {pages} pages.',
  offlineNotReady: "You're offline, and this tool hadn't finished getting ready to work offline. Connect once more, then open the file again.",
  readerNotLoaded: "PDkef couldn't load the part that reads PDFs. Your file is fine and stays on your device. Check your connection, then reload to try again.",
  outOfMemory: 'This device ran out of memory. Your file is {size}, and working on it takes several times that. Close other tabs and apps, then try again. If that is not enough, use a device with more memory, or work on a smaller part of the file.',
  unknownProtection: "This PDF has a kind of protection PDkef can't open. Open it in the app it came from, save a copy without the protection, then try that copy.",
  replacementGone: '{name} didn’t open. It may have been moved or deleted since you picked it.',
  stillOpen: '{open} is still open.',
  replacedKept: '{name} is in your recent files on the home page, with everything you’ve done.',
};

/** The line for a file that could not be opened, in the given words or this module's English. */
export const failedToLoadLine = (messages?: PdfLoadMessages): string => ({ ...englishPdfLoadMessages, ...messages }).loadFailed;

/** The line for a failed load's reason, naming the file's size where that is the reason, in the given words or this module's English. */
export function loadFailureLine(failure: LoadFailure | null, messages?: PdfLoadMessages, bytes = 0): string | null {
  if (!failure) return null;
  const t = { ...englishPdfLoadMessages, ...messages };
  return {
    'offline-not-ready': t.offlineNotReady, 'reader-not-loaded': t.readerNotLoaded,
    'out-of-memory': outOfMemoryLine(t.outOfMemory, bytes), 'unknown-protection': t.unknownProtection,
  }[failure];
}

/** What is said of a replacement that could not be read, while the document it would have replaced stays open. */
export function replacementGoneLine(name: string, open: string, reason: string | null, messages?: PdfLoadMessages): string {
  const m = { ...englishPdfLoadMessages, ...messages };
  return `${reason ?? formatPdfLoadMessage(m.replacementGone, { name })} ${formatPdfLoadMessage(m.stillOpen, { open })}`;
}

/** Where the document is that a file which did not open replaced. */
export const replacedKeptLine = (name: string, messages?: PdfLoadMessages): string =>
  formatPdfLoadMessage({ ...englishPdfLoadMessages, ...messages }.replacedKept, { name });

function formatPdfLoadMessage(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in params ? String(params[key]) : match));
}

interface PdfLoadOptions {
  file: File;
  bytes: ArrayBuffer;
  restored?: boolean;
  loadIdRef: { current: number };
  /** The active loader owns both pdf.js handles until it is replaced or unmounted. */
  loadControllerRef: { current: PdfLoadController | null };
  initialize: () => void;
  onDocument: (document: PDFDocumentProxy, isCurrent: () => boolean) => Promise<void> | void;
  /**
   * RED-56: where a document already handed to `onDocument` goes when its load is cancelled. The
   * tool's `pdfDocument` prop may still be rendering it, so a tool that passes this (see
   * `useDocumentRetirement`) destroys it after the prop has swapped; without it, cancel destroys
   * immediately. A document never handed over has no reader and is always destroyed at once.
   */
  retireDocument?: (document: PDFDocumentProxy, release: () => void) => void;
  setStatus: (status: LoadStatus) => void;
  setAnnouncement: (message: string) => void;
  messages?: PdfLoadMessages;
  /**
   * A protected PDF (needs a password, or opens but carries an owner password) is not a failed load:
   * a tool that passes this gets the kind and nothing else happens - no `fail`, no draft cleared, no
   * report, no `onDocument`. A tool that passes none (Sign) loads exactly as before.
   */
  onNeedsUnlock?: (kind: 'needs-password' | 'owner-restricted') => void;
  /**
   * MEM-44: why the load failed, where the card needs more than the status. Null when a load starts;
   * 'offline-not-ready' when the engine could not be fetched offline, 'reader-not-loaded' when it did not load online
   * and the reload path did not take it (the file is fine either way).
   */
  setLoadFailure?: (failure: LoadFailure | null) => void;
  /** PDK-144: the open passed the limit and why; it is still going. Null when a load starts and when it ends. */
  setSlowOpen?: (why: SlowOpen | null) => void;
  /** Read at the catch; a test supplies it. */
  isOnline?: () => boolean;
  /** PDK-134: where a stale-build chunk failure is announced; defaults to `window`. A test supplies it. */
  chunkFailureTarget?: EventTarget;
}

export interface PdfLoadController {
  cancel: () => void;
}

type OpenStage = 'pdfjs_import' | 'parse' | 'permissions' | 'on_document';

/** Tells us of an open that passed the limit. The stage tells a stuck engine import from a stuck parse. */
function reportSlowOpen(open: { bytes: number; stage: OpenStage; restored: boolean; taskStarted: boolean }, facts: Facts, openFacts: ReturnType<ReturnType<typeof watchOpen>['facts']>) {
  // The network last (PDK-170): what pdf.js itself was doing while it was imported, its worker after.
  const network = codeLoadFacts(open.stage === 'pdfjs_import' ? 'pdfjs' : 'pdfjs_worker');
  const error = new PdfOpenTimedOut({ purpose: 'editor', limitMs: OPEN_LIMIT_MS, ...open }).add({ ...facts, ...network });
  recordStep('open_stall'); // before the report, so it carries this
  reportError('pdf_render', error, `load_timeout_${open.stage}`, { open: openFacts });
}

/**
 * What a failed open is reported as. pdf.js's own code file that did not load is ours to name (PDK-177): left to
 * `openFailed` it stays the browser's error, which has no frames of ours and is only counted, so nothing said it was
 * pdf.js, how long the open waited, or what the network was doing.
 */
function failedOpen(error: unknown, open: { bytes: number; pages?: number; stage: OpenStage; restored: boolean; waitedMs: number; slowShown: boolean }) {
  const { waitedMs, slowShown, ...file } = open;
  if (open.stage !== 'pdfjs_import' || !(error instanceof Error) || !hasChunkLoadFailure(error)) {
    return documentFailed(`${editorName()}Open`, error, {
      bytes: file.bytes, pages: known(file.pages), stage: file.stage, restored: file.restored, elapsed_ms: Math.round(waitedMs), slow_shown: slowShown,
    });
  }
  return new PdfjsImportFailed(error, {
    failed_with: errorName(error), stage: open.stage, bytes: open.bytes, restored: open.restored,
    elapsed_ms: Math.round(waitedMs), slow_shown: slowShown, ...codeLoadFacts('pdfjs'),
  });
}

/** pdf.js names a protection it does not know only in its message (CipherTransformFactory in its worker). */
const isUnknownProtection = (error: unknown) =>
  error instanceof Error && /unknown encryption method|unsupported encryption algorithm|unknown crypto method/i.test(error.message);

/** PDK-177, PDK-163, PDK-253: the reader, the device or the protection, so the card does not call the file damaged. Null when it is the file. */
function failureOf(failed: unknown, error: unknown): LoadFailure | null {
  if (failed instanceof PdfjsImportFailed) return 'reader-not-loaded';
  if (isOutOfMemory(error)) return 'out-of-memory';
  return isUnknownProtection(error) ? 'unknown-protection' : null;
}

/**
 * An open document keeps its loading task for life. Left in place, the task's callback would keep this load, the load the
 * screen it came from, and that screen the document before it: every file opened in a tab stayed in memory (PDK-165).
 */
function forgetLoad(task: PDFDocumentLoadingTask | null) {
  if (task) Reflect.set(task, 'onProgress', null);
}

/**
 * Loads a source PDF for either editor with one race guard and one slow-open policy.
 * Tool-specific state is deliberately supplied as callbacks: Sign owns page-size
 * loading and its reducer, while Redact owns its simpler page state.
 */
export async function loadPdf({
  file,
  bytes,
  restored = false,
  loadIdRef,
  loadControllerRef,
  initialize,
  onDocument,
  setStatus,
  setAnnouncement,
  messages,
  onNeedsUnlock,
  retireDocument,
  setLoadFailure,
  setSlowOpen,
  isOnline = () => navigator.onLine,
  chunkFailureTarget,
}: PdfLoadOptions) {
  const t: Required<PdfLoadMessages> = { ...englishPdfLoadMessages, ...messages };
  // A replacement is an ownership transfer: make the old load unable to write
  // state before beginning the new one, and release its worker/document work.
  loadControllerRef.current?.cancel();
  const loadId = ++loadIdRef.current;
  let cancelled = false;
  let loadingTask: PDFDocumentLoadingTask | null = null;
  let document: PDFDocumentProxy | null = null;
  let completed = false;
  let published = false;
  const reader = watchReader(); // whether the PDF reader itself works here, for a timeout report (PDK-144)
  const controller: PdfLoadController = {
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      reader.stop(); // here too: a hung open that was replaced never reaches the `finally`
      // Destroying the loading task tears down the document's transport as well.
      const release = () => {
        disposePdfHandle(loadingTask);
        disposePdfHandle(document);
      };
      if (published && document && retireDocument) retireDocument(document, release);
      else release();
      if (loadControllerRef.current === controller) {
        loadControllerRef.current = null;
      }
    },
  };
  loadControllerRef.current = controller;
  initialize();
  setLoadFailure?.(null);
  setSlowOpen?.(null);
  setStatus('loading');

  const isCurrent = () => !cancelled && loadIdRef.current === loadId && loadControllerRef.current === controller;
  // The saved work stays, whatever failed: the file opened when the marks were made, and one sent over from another
  // tool says nothing about the marks on the file before it (PDK-144).
  const fail = (failure: LoadFailure | null = null) => {
    if (!isCurrent()) return;
    if (failure) setLoadFailure?.(failure);
    setStatus('error');
    setAnnouncement(loadFailureLine(failure, t, file.size) ?? t.loadFailed);
  };

  // Where the open is waiting, so the report of a slow open can say which stage it was at.
  let stage: OpenStage = 'pdfjs_import';

  const watch = watchOpen(bytes.byteLength, restored); // facts for a timeout report (PDK-144)

  // At the limit nothing is cut off: a slow download or a heavy file still opens by itself, and the card says which it
  // is. Counts only visible, awake time: a person on another tab or with a closed laptop is never told or reported.
  let slow = false;
  const showSlow = () => { slow = true; setSlowOpen?.(slowOpenReason(watch.received(), bytes.byteLength)); };
  const limit = visibleTimeout(OPEN_LIMIT_MS, (time) => {
    if (!isCurrent()) return;
    showSlow();
    reportSlowOpen({ bytes: bytes.byteLength, stage, restored, taskStarted: loadingTask !== null }, { ...time, received: watch.received(), ...reader.facts() },
      watch.facts(loadingTask !== null, isOnline()));
    watch.stop(); // the facts are sent, and an import that never settles never reaches the `finally`
    reader.stop(); // the probe has answered, and a busy device should not keep two readers
  });

  try {
    const lib = await getPdfjs();
    if (!isCurrent()) return;
    loadingTask = lib.getDocument({ data: bytes.slice(0), wasmUrl: PDFJS_WASM_URL });
    // pdf.js calls this once, when the worker has the file's data.
    recordStep('doc_req');
    loadingTask.onProgress = () => {
      if (!isCurrent()) return;
      watch.markReceived();
      if (slow) showSlow(); // the reader came late: now it is the file being worked on
    };
    if (!slow) reader.started(lib.getDocument, loadingTask); // after the report its answer has nowhere to go
    stage = 'parse';
    document = await loadingTask.promise;
    if (!isCurrent()) {
      // A loading task can resolve at the exact moment it is replaced. Its
      // controller was already cancelled, so dispose the newly surfaced
      // document here rather than retaining a worker/document orphan.
      disposePdfHandle(document);
      return;
    }
    recordStep('doc_ok');
    if (onNeedsUnlock) {
      stage = 'permissions';
      const protection = classifyPdfOpen({ opened: true, permissions: await document.getPermissions() });
      if (!isCurrent()) return;
      if (protection === 'owner-restricted') {
        onNeedsUnlock(protection);
        return;
      }
    }
    published = true;
    stage = 'on_document';
    await onDocument(document, isCurrent);
    if (!isCurrent()) return;
    completed = true;
    recordStep('open_ok');
    setStatus('editing');
    setAnnouncement(
      restored
        ? formatPdfLoadMessage(t.restoredTemplate, { name: file.name })
        : formatPdfLoadMessage(t.loadedTemplate, { name: file.name, pages: document.numPages }),
    );
  } catch (error) {
    if (!isCurrent()) return;
    if (onNeedsUnlock && Reflect.get(Object(error), 'name') === 'PasswordException') {
      onNeedsUnlock(classifyPdfOpen({ opened: false, error }) as 'needs-password');
      return;
    }
    // PDK-134: the page is reloading onto the current build, so no error, no report; status stays as it is.
    if (handOffChunkFailure(error, { online: isOnline(), target: chunkFailureTarget })) return;
    // MEM-44: not a bug and not a bad file, so nothing is reported.
    if (isOfflineEngineFailure(error, isOnline())) {
      fail('offline-not-ready');
      return;
    }
    recordStep('doc_err');
    const failed = failedOpen(error, { bytes: bytes.byteLength, pages: document?.numPages, stage, restored, waitedMs: watch.waitedMs(), slowShown: slow });
    reportError('pdf_render', failed, 'load_document');
    console.error(error);
    fail(failureOf(failed, error));
  } finally {
    for (const running of [limit, watch, reader]) running.stop();
    forgetLoad(loadingTask);
    if (isCurrent()) setSlowOpen?.(null);
    // The completed, current controller retains its document for the canvas.
    // Every other path (error, replacement, unmount) releases it.
    if (!completed) controller.cancel();
  }
}
