import { useEffect, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { failedToLoadLine, loadFailureLine, loadPdf as loadEditorPdf, replacedKeptLine, replacementGoneLine, type LoadFailure, type PdfLoadController, type PdfLoadMessages } from '#editor/workspace/loadPdf.ts';
import {
  useEditorDraftPersistence,
  type EditorDraftInitialState,
  type UseEditorDraftPersistenceOptions,
} from '#editor/workspace/useEditorDraftPersistence.ts';
import { seedUniqueId } from '#editor/model/ids.ts';
import { recordsIn, type HistoryElement } from '#editor/model/actionHistory.ts';
import { cacheRecentFile } from '#lib/drafts/draftStore.ts';
import { clearDraftHintAttribute } from '#lib/drafts/useDraftLifecycle.ts';
import { carryOnReload, saveCarried } from '#lib/handoff/carryOnReload.ts';
import { deriveFileKind, isPdfFile, mimeTypeOf } from '#lib/handoff/fileKind.js';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import type { EditorToolId } from '#lib/app/toolIds.ts';
import type { SlowOpen } from '#lib/pdf/slowOpen.ts';
import { imageToPdfBytes } from '#lib/images/imageToPdfBytes.ts';
import { editorName } from '#editor/workspace/editorName.ts';
import { readPickedFile } from '#lib/files/readPickedFile.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { isOutOfMemory } from '#lib/telemetry/outOfMemory.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { watchStep } from '#lib/telemetry/watchdog.ts';
import { useDocumentRetirement } from './useDocumentRetirement.ts';
import { useReadingPlace } from './useReadingPlace.ts';

/**
 * ARCH-37: the file session Sign and Redact share. One place owns how a PDF gets into an editor:
 * the picked-file guard, the load slot that makes a manual pick beat a slow draft restore, the
 * race-guarded pdf.js load, unique-id seeding, the recents entry, draft persistence, and the
 * installed app's "Open with" (File Handling API `launchQueue`).
 *
 * What stays with the tool is its own state: what a load resets (`initialize`), what it does with
 * the document (`onDocument`), how a coarse status reaches its store (`setLoadStatus`), and the
 * document's elements for the draft. The announcements are the tool's own: it passes `messages`.
 */

export type NeedsUnlockKind = 'needs-password' | 'owner-restricted';

export interface EditorSessionMessages {
  /** Nothing in the pick was a PDF. */
  invalidPdf: string;
  needsPassword: string;
  ownerRestricted: string;
  /** RED-77: a picture could not be turned into a page. Falls back to `invalidPdf`. */
  invalidImage?: string;
  /** RED-77: the loaded line for a picture ({name}), where the PDF line would say "PDF". */
  pictureLoadedTemplate?: string;
  /** Failure, loaded and restored lines (see loadPdf.ts). */
  load?: PdfLoadMessages;
}

type DraftOptions<TElement extends HistoryElement> = Pick<
  UseEditorDraftPersistenceOptions<TElement>,
  'elements' | 'actionHistory' | 'carried' | 'details' | 'skipped' | 'pageTurns' | 'isDirty' | 'isElement'
>;

export interface EditorFileSessionOptions<TElement extends HistoryElement> {
  tool: EditorToolId;
  /** The open file, if any: a pick over an open file records `replace_file`. */
  file: File | null;
  /** The document the tool renders from, kept alive until its replacement has painted (RED-56). */
  pdfDocument: PDFDocumentProxy | null;
  /** The tool's own status string, which draft persistence reads. */
  status: string;
  setLoadStatus: (status: 'loading' | 'editing' | 'error') => void;
  setAnnouncement: (message: string) => void;
  /** A protected PDF: the tool shows its unlock state. The session announces it. */
  onNeedsUnlock: (kind: NeedsUnlockKind) => void;
  /** A new document is starting (fresh pick, restore or launch): reset the tool's state. */
  initialize: (document: { file: File; bytes: ArrayBuffer; preset: EditorDraftInitialState<TElement>; restored: boolean }) => void;
  /**
   * A fresh file with no saved work, before anything else sees it: the tool may hand back other bytes
   * and the document's first elements (Sign reads standard comments back and takes them out of the PDF).
   * Those bytes are what pdf.js and the export get (`editBytesRef`); the draft and recents keep the source,
   * or the marks would be lost with no saved work to hold them. Saved work that was read back this way
   * runs it again for the bytes only. Not undoable, never logged.
   */
  prepareFile?: (bytes: ArrayBuffer, tool: string) => Promise<{ bytes: ArrayBuffer; elements: TElement[] }>;
  /**
   * RED-77: a tool that opens pictures has the session turn one into PDF bytes for pdf.js. The picture's own bytes stay
   * the source: the draft identity, recents and `fileBytesRef` hold them, so the same picture finds its
   * saved work again. Only pdf.js sees the PDF. Without this option a picture is refused, as today (Sign).
   */
  opensImages?: boolean;
  /** pdf.js accepted the file. Resolve with page sizes etc.; the session adds it to recents after. */
  onDocument: (document: PDFDocumentProxy, isCurrent: () => boolean) => Promise<void> | void;
  /** The open file is stored on the device, so it can be found again; not called when it could not be. */
  onKept?: (bytes: ArrayBuffer) => void;
  draft: DraftOptions<TElement>;
  messages: EditorSessionMessages;
  /** Reloads the page (PDK-144); a test supplies it. */
  reloadPage?: () => void;
}

const SLOW_COMMENT_READ_MS = 20_000;

/** Reading a file's own highlights and comments back, before it opens, has not finished: the page shows nothing yet. */
class ReadCommentsStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor(tool: string, bytes: number) {
    super(`${tool}ReadCommentsStalled`, 'reading the comments already in the file is taking longer than expected', { bytes, pages: 'unknown' }, { limitMs: SLOW_COMMENT_READ_MS });
  }
}

/** The tool's read-back of the file, watched so that one that does not finish is reported. */
function prepareWatched<TElement extends HistoryElement>(
  prepareFile: NonNullable<EditorFileSessionOptions<TElement>['prepareFile']>,
  bytes: ArrayBuffer,
  tool: EditorToolId,
) {
  const name = editorName(tool);
  const watch = watchStep('pdf_tool_run', 'stall_read_comments', new ReadCommentsStalled(name, bytes.byteLength));
  return prepareFile(bytes, name).finally(() => watch.done());
}

/** No saved work. Work that was read back stays saved work even when everything imported was deleted. */
const isFresh = (preset: EditorDraftInitialState<any>) => !preset.readBack && preset.elements.length === 0 && preset.actionHistory.length === 0;

/**
 * The bytes to edit, with the file's own annotations taken out, and the work to open them with. On a restore the saved
 * elements win, also where the person deleted some. Null when the load stops here: a newer one took over, or the annotations
 * of saved work could not be taken out (no reader, no memory). Opened then, every mark would show twice, deleted ones again,
 * and a download would hold both; the work stays saved for the next try.
 */
async function readBackInto<TElement extends HistoryElement>(
  preset: EditorDraftInitialState<TElement>, bytes: ArrayBuffer, isCurrent: () => boolean,
  optionsRef: { current: EditorFileSessionOptions<TElement> }, setFailedOpen: SetFailedOpen,
) {
  const { prepareFile, tool } = optionsRef.current;
  const { bytes: editBytes, elements } = await prepareWatched(prepareFile!, bytes, tool);
  if (!isCurrent()) return null;
  // `saved: false`: this tool has no work of its own on the file, only what the file came with.
  if (isFresh(preset)) return { editBytes, preset: { ...preset, elements, saved: false, ...(editBytes !== bytes ? { readBack: true } : {}) } };
  if (editBytes !== bytes) return { editBytes, preset };
  showUnreadable(optionsRef, setFailedOpen); // reason: the reader has reported why
  return null;
}

/** The open file's bytes: the source, and what pdf.js and the export read. `readBackRef`: its annotations are elements now, saved with its work. */
function useOpenBytes() {
  const fileBytesRef = useRef<ArrayBuffer | null>(null);
  const editBytesRef = useRef<ArrayBuffer | null>(null);
  const readBackRef = useRef(false);
  const holdBytes = (source: ArrayBuffer, edit: ArrayBuffer, readBack: boolean) => {
    fileBytesRef.current = source;
    editBytesRef.current = edit;
    readBackRef.current = readBack;
  };
  return { fileBytesRef, editBytesRef, readBackRef, holdBytes };
}

/** Why the last open failed and the size of that file, for the card. */
type FailedOpen = { why: LoadFailure | null; size: number } | null;
type SetFailedOpen = (failed: FailedOpen) => void;

/** The device ran out of memory before pdf.js had the file (PDK-163), or null when it is the file. */
const shortage = (error: unknown) => (isOutOfMemory(error) ? 'out-of-memory' as const : null);

/**
 * A file that never reached pdf.js: the same "could not be opened" state a failed load ends in. A document already open
 * stays open, and `setStillOpen` gets the line that says so, with both names (PDK-253).
 */
function showUnreadable(
  optionsRef: { current: EditorFileSessionOptions<any> }, setFailedOpen: SetFailedOpen,
  { error, picked, setStillOpen }: { error?: unknown; picked?: File; setStillOpen?: (line: string) => void } = {},
) {
  const { file, status, messages: { load }, setLoadStatus, setAnnouncement } = optionsRef.current;
  const size = picked?.size ?? 0;
  const why = shortage(error);
  const reason = loadFailureLine(why, load, size);
  if (file && status !== 'error' && picked) {
    const line = replacementGoneLine(picked.name, file.name, reason, load);
    setStillOpen?.(line);
    setAnnouncement(line);
    return;
  }
  if (!file || status === 'error') {
    setFailedOpen({ why, size }); // over the reason of the file before it
    setLoadStatus('error');
  }
  setAnnouncement(reason ?? failedToLoadLine(load));
}

/**
 * PDK-253: the document a new file takes the place of. Its name is kept for the card, should the new file not open, but
 * only when the document is in recents with its work saved: the card then says it can be found there.
 */
function useReplacedDocument(optionsRef: { current: EditorFileSessionOptions<any> }) {
  const [keptName, setKeptName] = useState<string | null>(null);
  const inRecentsRef = useRef(false);
  const saveStateRef = useRef('idle');
  const leaving = () => {
    const { file, status } = optionsRef.current;
    if (!file || status === 'error') return; // nothing on screen to leave: a name kept before still holds
    const saved = saveStateRef.current === 'idle' || saveStateRef.current === 'saved';
    setKeptName(inRecentsRef.current && saved ? file.name : null);
  };
  /** The write of the open file to the device ended. */
  const settled = (kept: boolean, bytes: ArrayBuffer) => {
    inRecentsRef.current = kept;
    if (kept) optionsRef.current.onKept?.(bytes);
  };
  return { keptName, inRecentsRef, saveStateRef, leaving, settled };
}

/**
 * Reads a picked file's bytes, claiming the load slot. Null when the load stops here: a newer pick came while this one
 * was read, or it cannot be read (readPickedFile reports it; the person is told). With nothing open the slot is then
 * given back, so saved work can still come.
 */
function usePickedBytes(optionsRef: { current: EditorFileSessionOptions<any> }, loadStartedRef: { current: boolean }, setFailedOpen: SetFailedOpen) {
  const pickRef = useRef(0);
  const [stillOpenLine, setStillOpen] = useState<string | null>(null);
  const readPickedBytes = async (selected: File, picked: File[]): Promise<ArrayBuffer | null> => {
    loadStartedRef.current = true;
    setStillOpen(null);
    const pick = ++pickRef.current;
    try {
      const bytes = await readPickedFile(selected, editorName(optionsRef.current.tool), picked);
      return pick === pickRef.current ? bytes : null;
    } catch (error) {
      // expected: readPickedFile has already reported this failure
      if (pick !== pickRef.current) return null;
      loadStartedRef.current = optionsRef.current.file !== null;
      showUnreadable(optionsRef, setFailedOpen, { error, picked: selected, setStillOpen });
      return null;
    }
  };
  return { readPickedBytes, stillOpenLine };
}

/** The File behind a launch-queue handle, or null when it cannot be had (reported; the person is told). */
async function launchedFile(
  handle: { getFile: () => Promise<File> },
  optionsRef: { current: EditorFileSessionOptions<any> },
  setFailedOpen: SetFailedOpen,
): Promise<File | null> {
  try {
    return await handle.getFile();
  } catch (error) {
    reportError('pdf_tool_run', documentFailed(`${editorName(optionsRef.current.tool)}OpenLaunchedFile`, error, { bytes: 'unknown', pages: 'unknown' }), 'open_launched_file');
    showUnreadable(optionsRef, setFailedOpen);
    return null;
  }
}

/**
 * RED-77: the PDF bytes pdf.js reads for a picture, or null when the load stops here: a newer load took
 * over while it converted, or the picture could not be read (the person is told, nothing else changes).
 */
async function pictureAsPdf(
  selected: File,
  bytes: ArrayBuffer,
  ticket: number,
  ticketRef: { current: number },
  optionsRef: { current: EditorFileSessionOptions<any> },
  setFailedOpen: SetFailedOpen,
): Promise<ArrayBuffer | null> {
  try {
    const converted = await imageToPdfBytes(selected, bytes);
    if (ticket !== ticketRef.current) return null;
    // pdf.js may detach what it is given: it gets its own copy, never the source's buffer.
    return converted === bytes ? converted.slice(0) : converted;
  } catch (error) {
    reportError('pdf_tool_run', documentFailed(`${editorName(optionsRef.current.tool)}OpenPicture`, error, {
      bytes: bytes.byteLength, pages: 'unknown', mime: selected.type.split('/')[1] || 'none',
    }), 'open_picture');
    if (ticket !== ticketRef.current) return null;
    const live = optionsRef.current;
    const why = shortage(error);
    setFailedOpen({ why, size: selected.size });
    live.setLoadStatus('error');
    live.setAnnouncement(loadFailureLine(why, live.messages.load, selected.size) ?? live.messages.invalidImage ?? live.messages.invalidPdf);
    return null;
  }
}

/**
 * PDK-158: a fresh pick a reload would carry until it is stored on the device (a chunk that failed to load reloads
 * the page before pdf.js accepts the file). `load` hands `stored` the recents write once pdf.js accepts the file;
 * the pick is let go when that write settles, when the load ends without opening it (a reload under way holds it
 * still), on a newer pick and on unmount.
 *
 * Saved work is on the device already and is not carried. A hand-off is: its stored copy is used up when it is read, so
 * a reload before it opens would lose it (PDK-144).
 */
function useCarriedPick(tool: EditorToolId) {
  const releaseRef = useRef<(() => void) | null>(null);
  useEffect(() => () => releaseRef.current?.(), []);
  return async (selected: File, onDevice: boolean, load: (stored: (write: Promise<unknown>) => void) => Promise<void>) => {
    const release = onDevice ? () => {} : (releaseRef.current = carryOnReload(tool, selected));
    let opened = false;
    try {
      await load((write) => { opened = true; void write.finally(release); }); // reason: the write reports its own failure
    } finally {
      if (!opened) release();
    }
  };
}

/** PDK-144: why the open under way is slow, for SlowOpenCard, and the card's Reload. */
function useSlowOpen({ tool, status, reloadPage = () => location.reload() }: Pick<EditorFileSessionOptions<any>, 'tool' | 'status' | 'reloadPage'>) {
  const [slowOpen, setWhy] = useState<SlowOpen | null>(null);
  const savingRef = useRef(false);
  const openRef = useRef(0); // moves on whenever an open starts or ends
  const setSlowOpen = (why: SlowOpen | null) => {
    if (why) clearDraftHintAttribute(); // the page stays hidden while saved work reopens: the card must show
    else openRef.current += 1;
    setWhy(why);
  };
  // The reloaded page opens the same file by itself: a pick is stored for it first, saved work reopens
  // from the device. If the file opens meanwhile there is nothing left to retry, and the person may be working in it.
  const reloadToRetry = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    const asked = openRef.current;
    const saved = slowOpen === 'not-kept' ? 'stored' : await saveCarried(tool, () => openRef.current === asked);
    if (saved === 'stored') reloadPage();
    else if (saved === 'not-stored') setSlowOpen('not-kept');
    savingRef.current = false;
  };
  return { slowOpen: status === 'loading' ? slowOpen : null, setSlowOpen, reloadToRetry };
}

/**
 * PDK-144: the page stays hidden while saved work reopens, until the editor is on screen. An open that ends with no
 * document (a damaged or locked file) has no editor to show, so the message it ends with lifts the hiding.
 */
function revealingEveryEnd<TElement extends HistoryElement>(options: EditorFileSessionOptions<TElement>): EditorFileSessionOptions<TElement> {
  // PDK-308: its pages go, and the browser would keep the scroll at the end of what is left, under the tool. iOS can lose
  // this one; useReadingPlace makes sure once the new file is there.
  const openFileLeaves = () => { if (options.file) window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); };
  return {
    ...options,
    initialize: (document) => {
      openFileLeaves();
      options.initialize(document);
    },
    setLoadStatus: (status) => {
      if (status === 'error') {
        clearDraftHintAttribute();
        openFileLeaves(); // a picture that could not be opened ends here, before `initialize`
      }
      options.setLoadStatus(status);
    },
    onNeedsUnlock: (kind) => {
      clearDraftHintAttribute();
      options.onNeedsUnlock(kind);
    },
  };
}

export function useEditorFileSession<TElement extends HistoryElement>(options: EditorFileSessionOptions<TElement>) {
  const { tool, file, pdfDocument, status, draft } = options;
  const optionsRef = useRef(options);
  optionsRef.current = revealingEveryEnd(options);

  const { fileBytesRef, editBytesRef, readBackRef, holdBytes } = useOpenBytes();
  const [failedOpen, setFailedOpen] = useState<FailedOpen>(null);
  const loadFailure = failedOpen?.why ?? null;
  const retireDocument = useDocumentRetirement(pdfDocument);
  useReadingPlace(tool, file, status);
  const loadIdRef = useRef(0);
  const loadControllerRef = useRef<PdfLoadController | null>(null);
  // Whichever of {manual file pick, draft restore} happens first (in call order) wins outright; the other is skipped.
  // The loadId guard alone doesn't cover a slow draft restore that resolves *after* a fast manual pick has already
  // finished editing: it would still be "the newer call" and clobber it.
  const loadStartedRef = useRef(false);
  const { readPickedBytes, stillOpenLine } = usePickedBytes(optionsRef, loadStartedRef, setFailedOpen);
  // Every load takes a ticket before preparing its file; one overtaken by a newer load while it prepared stops.
  const prepareTicketRef = useRef(0);

  const { keptName, inRecentsRef, saveStateRef, leaving, settled } = useReplacedDocument(optionsRef);
  const carry = useCarriedPick(tool);
  const { slowOpen, setSlowOpen, reloadToRetry } = useSlowOpen(options);
  useEffect(() => () => {
    loadIdRef.current++;
    loadControllerRef.current?.cancel();
  }, []);

  // Core loader shared by fresh picks, launches and draft restore. `bytes` is the source PDF;
  // `preset` seeds restored elements and history. Overlapping calls are ordered by loadPdf.ts: a
  // newer one retires the older, so a late draft restore can never overwrite a fresh pick.
  const loadPdf = async (
    selected: File,
    bytes: ArrayBuffer,
    preset: EditorDraftInitialState<TElement> = { elements: [], actionHistory: [] },
    restored = false,
  ) => {
    const ticket = ++prepareTicketRef.current;
    inRecentsRef.current = false;
    await carry(selected, !!preset.saved, async (stored) => {
      let pdfBytes: ArrayBuffer | null = null; // a picture turned into a page, which only pdf.js reads
      let editBytes = bytes;
      if (optionsRef.current.opensImages && deriveFileKind(selected) === 'image') {
        pdfBytes = await pictureAsPdf(selected, bytes, ticket, prepareTicketRef, optionsRef, setFailedOpen);
        if (!pdfBytes) return;
      } else if ((preset.readBack || isFresh(preset)) && optionsRef.current.prepareFile) {
        const read = await readBackInto(preset, bytes, () => ticket === prepareTicketRef.current, optionsRef, setFailedOpen);
        if (!read) return;
        ({ editBytes, preset } = read);
      }
      const live = optionsRef.current;
      const m = live.messages;
      await loadEditorPdf({
        file: selected, bytes: pdfBytes ?? editBytes, restored, loadIdRef, loadControllerRef, retireDocument, setSlowOpen,
        setLoadFailure: (why) => setFailedOpen({ why, size: selected.size }),
        setStatus: live.setLoadStatus,
        setAnnouncement: live.setAnnouncement,
        messages: pdfBytes && m.pictureLoadedTemplate ? { ...m.load, loadedTemplate: m.pictureLoadedTemplate } : m.load,
        onNeedsUnlock: (kind) => {
          live.onNeedsUnlock(kind);
          live.setAnnouncement(kind === 'needs-password' ? m.needsPassword : m.ownerRestricted);
        },
        initialize: () => {
          live.initialize({ file: selected, bytes: editBytes, preset, restored });
          seedUniqueId([...preset.elements, ...recordsIn(preset.actionHistory)]);
          holdBytes(bytes, editBytes, !!preset.readBack);
        },
        onDocument: async (doc, isCurrent) => {
          await live.onDocument(doc, isCurrent);
          if (!isCurrent()) return;
          // The cache holds source bytes only, never the editable state. Saving after pdf.js accepts
          // the file avoids advertising a corrupt PDF on the home page.
          stored(cacheRecentFile(tool, {
            fileName: selected.name,
            fileType: mimeTypeOf(selected) ?? 'application/pdf', // a picture dropped with no type is still a picture
            fileBytes: bytes,
          }).then((kept) => { if (ticket === prepareTicketRef.current) settled(kept, bytes); }));
        },
      });
    });
  };

  // A manual pick and a File Handling API launch both already hold a real File. Claims the load
  // slot synchronously, before the first await, so it wins the mount-time draft-restore race.
  const loadFreshFile = async (selected: File, picked: File[] = [selected]) => {
    const replacing = optionsRef.current.file !== null;
    const bytes = await readPickedBytes(selected, picked);
    if (!bytes) return;
    recordAction(replacing ? 'replace_file' : 'add_files');
    leaving();
    await loadPdf(selected, bytes);
  };

  // No confirmation here: BasePdfTool asks before a replacement that would cost anything, so a file
  // reaching this handler has already been agreed to.
  const handleFilesAdded = async (fileList: FileList | File[]) => {
    const acceptsImages = !!optionsRef.current.opensImages;
    const pdfs = Array.from(fileList).filter((f) => isPdfFile(f) || (acceptsImages && deriveFileKind(f) === 'image'));
    if (pdfs.length === 0) {
      optionsRef.current.setAnnouncement(optionsRef.current.messages.invalidPdf);
      return;
    }
    await loadFreshFile(pdfs[0], Array.from(fileList));
  };

  const { isRestoring, draftSaveState } = useEditorDraftPersistence<TElement>({
    tool,
    file,
    fileBytes: fileBytesRef.current,
    ...draft,
    readBack: readBackRef.current,
    status,
    loadStartedRef,
    loadPdf,
  });

  saveStateRef.current = draftSaveState;

  // File Handling API (manifest.webmanifest's file_handlers, DEMO-03): an installed PDkef launched
  // with a PDF, e.g. from a file manager's "Open with". Unlike Web Share Target, the browser hands the
  // file straight to this page's JS - no POST, no service worker, no handoff record - so it loads
  // exactly like a manual pick.
  const loadFreshFileRef = useRef(loadFreshFile);
  loadFreshFileRef.current = loadFreshFile;
  useEffect(() => {
    const launchQueue = (window as any).launchQueue;
    if (!launchQueue) return;
    launchQueue.setConsumer(async (launchParams: { files?: any[] }) => {
      if (loadStartedRef.current || !launchParams.files || launchParams.files.length === 0) return;
      const selected = await launchedFile(launchParams.files[0], optionsRef, setFailedOpen);
      if (selected) await loadFreshFileRef.current(selected);
    });
  }, []);

  return {
    handleFilesAdded, loadFailure, slowOpen, reloadToRetry,
    loadFailureLine: loadFailureLine(loadFailure, options.messages.load, failedOpen?.size), // the card's line for a failure with the file fine
    stillOpenLine, // over the open document: its replacement could not be read
    keptLine: keptName && replacedKeptLine(keptName, options.messages.load), // on the card: where the replaced document is
    loadPdf,
    /** The source PDF's bytes as last loaded: the file's identity, what the draft and recents hold. */
    fileBytesRef,
    /** What pdf.js and the export read: the same buffer, unless `prepareFile` took annotations out of it. */
    editBytesRef,
    loadStartedRef, loadIdRef,
    loadControllerRef,
    isRestoring,
    draftSaveState,
  };
}
