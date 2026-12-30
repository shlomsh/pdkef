import { applyRotation, embedPageNumberFont, stampPageNumber } from '#lib/pages/pageOps.js';
import { mergedFileName } from './mergePlan.ts';
import { addFileOutline } from './outline.js';
import { savePace } from '#lib/pdf/pdfLibPace.ts';
import { getPdfLib } from '#lib/pdf/pdfLib.js';
import { loadPdfWithPages } from '#lib/pdf/loadPdfPages.ts';
import { throwIfAborted } from '#lib/output/abort.js';
import { addImagePage, hasImageSignature } from '#lib/images/imagePage.js';
import { hasPdfHeader } from '#lib/pdf/pdfHeader.ts';
import { isEncryptedPdfError } from '#lib/pdf/encryptedPdfError.ts';
import { deriveFileKind, mimeTypeOf } from '#lib/handoff/fileKind.js';
import { goneCauseOf } from '#lib/files/sourceFileGone.ts';
import { readSourceBytes } from './sourceBytes.ts';

export { mergedFileName };

// MERGE-15: the title for a source file's outline entry - its own file name
// with a trailing ".pdf" (or photo extension) dropped, since the extension is implied by "this is
// a bookmark in a PDF" and every other tool's own naming (mergedFileName
// etc.) already treats ".pdf" as noise rather than part of the name.
function fileOutlineTitle(fileName) {
  return fileName.replace(/\.(pdf|jpe?g|png)$/i, '');
}

// A photo takes part in a merge as a one-page source document, sized by the
// shared Image to PDF rule; a PDF is loaded as itself, with a lost page tree repaired (DEBT-55).
async function loadSourceDoc(PDFDocument, file, bytes) {
  if (deriveFileKind(file) !== 'image') return (await loadPdfWithPages(bytes)).doc;
  const doc = await PDFDocument.create();
  await addImagePage(doc, bytes, mimeTypeOf(file));
  return doc;
}

// A file the browser cannot read when it is added (moved, deleted or changed on disk since it was
// picked) is the person's to add again ('moved'); any other failure to read is 'unreadable'.
const readFailureReason = (cause) => (goneCauseOf(cause) ? 'moved' : 'unreadable');

// Thrown by inspectPdf()/mergePdfs() for a source file that can't take part
// in the merge, instead of a bare Error - the island needs fileIndex to
// point at the offending file in its list, and reason to choose between
// "ask for the password" (encrypted) and "this isn't a valid PDF"
// (unreadable) messaging; `not_pdf` is a file with no `%PDF-` marker at all,
// shown as unreadable and never reported. `cause` carries the original
// pdf-lib error for diagnostics/telemetry; it is never shown to the user (see CLAUDE.md - no
// file bytes or file-derived content leave the device, and stack traces can
// quote file content).
export class MergeFileError extends Error {
  constructor(message, { fileIndex, reason, cause } = {}) {
    super(message);
    this.name = 'MergeFileError';
    this.fileIndex = fileIndex;
    this.reason = reason;
    this.cause = cause;
  }
}

// Loads a PDF exactly once and reports what merge planning needs to know
// about it. Deliberately the only place that calls PDFDocument.load() for a
// given file outside of the actual copy step in mergePdfs() - MERGE-04 found
// that inspecting a file (for its page count and thumbnails) and then
// merging it used to each load it separately, which is both wasted work and
// two different places that could disagree about whether a file is
// encrypted.
//
// `{ ignoreEncryption: true }` is required for this to resolve at all for an
// encrypted file: without it pdf-lib throws on load rather than letting us
// read doc.isEncrypted and pageCount. Loading with ignoreEncryption does not
// decrypt page content, so an encrypted file's page count/creation date read
// back here are only ever the metadata pdf-lib can see without the
// password - which is all the merge UI needs to show a file card and route
// the user to "this file is password protected", not to actually copy its
// pages. A file that keeps its page list inside an encrypted object stream
// (PDF 1.5 and later) does not even give a count: it is encrypted, with none.
// The read here is the one read of the file (sourceBytes.ts): the merge and the autosave reuse it.
export async function inspectPdf(file, fileIndex = 0) {
  let bytes;
  try {
    bytes = await readSourceBytes(file);
  } catch (cause) {
    throw new MergeFileError(`Could not read file at index ${fileIndex}`, {
      fileIndex,
      reason: readFailureReason(cause),
      cause,
    });
  }

  // A photo is one page by definition: its signature is all inspection needs,
  // and the (costly) embed happens once, in the merge itself.
  if (deriveFileKind(file) === 'image') {
    if (hasImageSignature(new Uint8Array(bytes), mimeTypeOf(file))) {
      return { pageCount: 1, encrypted: false, creationDate: null };
    }
    throw new MergeFileError(`Could not parse photo at index ${fileIndex}`, { fileIndex, reason: 'unreadable' });
  }

  // Neither reader can open a file with no `%PDF-` in it, so it is the person's file, not a
  // bug: it surfaces as unreadable and is never reported (COMP-05).
  if (!hasPdfHeader(new Uint8Array(bytes))) {
    throw new MergeFileError(`Not a PDF at index ${fileIndex}`, { fileIndex, reason: 'not_pdf' });
  }

  const { PDFDocument } = await getPdfLib();

  let doc;
  let pageCount;
  try {
    doc = await loadSourceDoc(PDFDocument, file, bytes);
    pageCount = doc.getPageCount();
  } catch (cause) {
    if (isEncryptedPdfError(cause)) return { pageCount: null, encrypted: true, creationDate: null };
    throw new MergeFileError(`Could not parse PDF at index ${fileIndex}`, {
      fileIndex,
      reason: 'unreadable',
      cause,
    });
  }

  // The date is a sort hint, never a reason to refuse a file: pdf-lib throws on an empty or
  // malformed /CreationDate (`/CreationDate ()` in a real health-fund form), which used to read
  // as "damaged".
  let date = null;
  try {
    date = doc.getCreationDate();
  } catch {
    // expected: a PDF with a malformed creation date is a valid PDF, it just sorts without one
  }
  const creationDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date.getTime() : null;

  return {
    pageCount,
    encrypted: doc.isEncrypted,
    creationDate,
  };
}

// How long the merge works before it lets the page draw. Each turn it gives up is spent behind whatever is waiting, a
// redraw of the whole page list included, so many small files share one turn (PDK-292).
const WORK_BEFORE_YIELD_MS = 50;

/** Gives up a turn when enough work has passed since the last one. The first is given up at once, so a tapped Download shows it is preparing. */
function turnTaker() {
  let lastTurn = -Infinity;
  return async () => {
    if (performance.now() - lastTurn < WORK_BEFORE_YIELD_MS) return;
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    lastTurn = performance.now();
  };
}

// Merges PDF files into a single PDF Blob, following `plan` (or, without
// one, every page of every file in file order) - see mergePlan.ts for the
// PlanEntry shape the island builds this from via toMergeMap().
// Runs entirely in-memory in the browser - no network I/O.
export async function mergePdfs(files, options = {}, onProgress, signal) {
  if (typeof options === 'function') {
    // Back-compat shape: mergePdfs(files, onProgress[, signal]).
    signal = onProgress;
    onProgress = options;
    options = {};
  }

  // MERGE-15: `bookmarks` is off until Shlomi has opened the spike's sample
  // in Preview and Acrobat and said so - an outline in every merged file is
  // a product change, not a ticket default (review, 2026-09-13).
  const { addPageNumbers = false, title, bookmarks = false } = options;
  const hasExplicitPlan = Array.isArray(options.plan);

  throwIfAborted(signal);

  const { PDFDocument } = await getPdfLib();
  // Never pdf-lib's copyPages: it brings skipped pages along (PDK-258).
  const { copyPagesInto } = await import('#editor/adapters/pdf/keptPages.ts');
  const merged = await PDFDocument.create();

  let font = null;
  if (addPageNumbers) {
    font = await embedPageNumberFont(merged);
  }

  // Output pages are numbered 1..N in final plan order, regardless of which
  // file or pass added them (see both addPage sites below).
  let outputPageNumberCounter = 0;

  // For an explicit plan, loading happens in file order (below) but the
  // final page order must follow the PLAN's order, which can interleave
  // files (MERGE-09's cross-file drag). So this is two passes: load each
  // referenced file once and copyPagesInto() its kept (non-skipped) pages in
  // one batch per file, recording that batch; then walk the plan itself in
  // its own order to addPage() - see the per-file cursor below, which
  // consumes each file's batch in the same order copyPagesInto() produced it.
  //
  // Grouped up front so a fileIndex absent from this map (no key at all, as
  // opposed to an empty array) means the plan never mentions that file, so
  // it is skipped entirely below without ever being loaded - distinct from
  // a file every one of whose entries is skipped, which still gets a (now
  // empty) bucket and so is still loaded, still checked for encryption, but
  // copies nothing.
  const keptEntriesByFileIndex = new Map();
  const referencedFileIndices = new Set();
  if (hasExplicitPlan) {
    for (const entry of options.plan) {
      referencedFileIndices.add(entry.fileIndex);
      if (entry.skipped) continue;
      const bucket = keptEntriesByFileIndex.get(entry.fileIndex);
      if (bucket) bucket.push(entry);
      else keptEntriesByFileIndex.set(entry.fileIndex, [entry]);
    }
  }

  // fileIndex -> array of copied PDFPage objects, in the same order as that
  // file's bucket in keptEntriesByFileIndex (so the addPage phase's cursor
  // can walk both in lockstep).
  const copiedPagesByFileIndex = new Map();

  // MERGE-15: fileIndex -> index (in the merged doc) of that file's first
  // surviving page, recorded the moment its first non-skipped page is
  // actually addPage()'d - so a file that contributes nothing (dropped by
  // the plan, or every one of its entries skipped) never gets a key, and a
  // file whose pages land non-contiguously (cross-file reordering) still
  // only ever records its *first* output position. Populated regardless of
  // the `bookmarks` option (the bookkeeping is cheap); only read below if
  // `bookmarks` is on.
  const firstOutputPageIndexByFile = new Map();

  // Always walk every position in `files`, in order, so onProgress((filesDone)/(files.length)) fires once per file
  // exactly as it always has - a file the plan drops entirely still occupies a slot in that count, it is just never
  // loaded.
  const takeTurn = turnTaker();
  for (let fileIndex = 0; fileIndex < files.length; fileIndex += 1) {
    await takeTurn();
    throwIfAborted(signal);

    if (hasExplicitPlan && !referencedFileIndices.has(fileIndex)) {
      onProgress?.((fileIndex + 1) / files.length);
      continue;
    }

    const file = files[fileIndex];
    let source;
    try {
      const bytes = await readSourceBytes(file); // read when it was added: a file moved or changed since still merges (PDK-170)
      source = await loadSourceDoc(PDFDocument, file, bytes);
    } catch (cause) {
      throw new MergeFileError(`Could not read file at index ${fileIndex}`, {
        fileIndex,
        reason: isEncryptedPdfError(cause) ? 'encrypted' : 'unreadable',
        cause,
      });
    }

    // Checked before copyPagesInto(): that call is where an encrypted file
    // blows up today (see MERGE-04), so we surface a precise "this file is
    // encrypted" error here rather than let pdf-lib throw a generic parse
    // error from inside the copy.
    if (source.isEncrypted) {
      throw new MergeFileError(`File at index ${fileIndex} is password protected`, {
        fileIndex,
        reason: 'encrypted',
      });
    }

    if (hasExplicitPlan) {
      const keptEntries = keptEntriesByFileIndex.get(fileIndex) ?? [];
      const copiedPages = await copyPagesInto(source, merged, keptEntries.map((entry) => entry.pageIndex), { form: false });
      copiedPagesByFileIndex.set(fileIndex, copiedPages);
    } else {
      // No explicit plan: every page of every file, in file order - which
      // is exactly the order this loop already visits files and pages in,
      // so pages can be added directly here without a second pass.
      const copiedPages = await copyPagesInto(source, merged, source.getPageIndices(), { form: false });
      if (copiedPages.length > 0) {
        firstOutputPageIndexByFile.set(fileIndex, merged.getPageCount());
      }
      for (const copiedPage of copiedPages) {
        const addedPage = merged.addPage(copiedPage);
        if (addPageNumbers) {
          outputPageNumberCounter += 1;
          stampPageNumber(addedPage, `${outputPageNumberCounter}`, font);
        }
      }
    }

    onProgress?.((fileIndex + 1) / files.length);
  }

  if (hasExplicitPlan) {
    throwIfAborted(signal);
    // Second pass: add pages in the plan's own order, consuming each file's
    // copied-page batch with a per-file cursor (plan order can interleave
    // files, but within one file it always matches copyPagesInto()'s order).
    const cursorByFileIndex = new Map();
    for (const entry of options.plan) {
      if (entry.skipped) continue;
      const cursor = cursorByFileIndex.get(entry.fileIndex) ?? 0;
      const copiedPages = copiedPagesByFileIndex.get(entry.fileIndex);
      const copiedPage = copiedPages[cursor];
      cursorByFileIndex.set(entry.fileIndex, cursor + 1);

      if (!firstOutputPageIndexByFile.has(entry.fileIndex)) {
        firstOutputPageIndexByFile.set(entry.fileIndex, merged.getPageCount());
      }

      const addedPage = merged.addPage(copiedPage);
      applyRotation(addedPage, entry.rotation);

      if (addPageNumbers) {
        outputPageNumberCounter += 1;
        stampPageNumber(addedPage, `${outputPageNumberCounter}`, font);
      }
    }
  }

  throwIfAborted(signal);

  // A one-entry outline is noise (the bookmark names the whole document), so
  // the outline only exists once two or more files made it into the output.
  if (bookmarks && firstOutputPageIndexByFile.size >= 2) {
    // Order entries by their output page, not by file order: with MERGE-09
    // reordering, file order and output order can disagree, and a bookmark
    // list should walk forward through the document like any other outline.
    const outlineEntries = [...firstOutputPageIndexByFile.entries()]
      .sort(([, a], [, b]) => a - b)
      .map(([fileIndex, pageIndex]) => ({
        title: fileOutlineTitle(files[fileIndex].name),
        pageIndex,
      }));
    await addFileOutline(merged, outlineEntries);
  }

  if (typeof title === 'string' && title.length > 0) {
    merged.setTitle(title);
  }

  const mergedBytes = await merged.save(savePace());
  return new Blob([mergedBytes], { type: 'application/pdf' });
}
