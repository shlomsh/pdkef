/**
 * The one way to open a PDF with pdf-lib (ARCH-39): which encryption policy, and whether to
 * repair a lost page tree (DEBT-54). Every tool that opens a document with pdf-lib goes through here.
 *
 * `PDFDocument.load` succeeds on a file whose catalog lost its /Pages entry and only
 * `getPageCount()` throws. With `repair`, when exactly one page-tree root survives we repoint
 * the catalog at it, save, and hand back the repaired bytes so pdf.js (thumbnails) and export
 * read the same file. A page list we cannot rebuild throws `PdfPageListLost` over pdf-lib's own error,
 * or `EncryptedPDFError` when it is unreadable because the file is locked. Every open also repoints broken /Parent links (DEBT-82), which would
 * otherwise make `page.getSize()` throw, and gives a catalog that lost its /Type its type back.
 */
import { getPdfLib } from './pdfLib.js';
import { PdfPageListLost, PdfParseFailed, isPdfLibParseError } from './pdfErrors.ts';
import { PDF_REPAIRS } from './pdfRepairs.ts';
import { toBytes } from '../output/toBytes.js';
import { diagnosePageTree, repairCatalogType, repairPageParents, repairPageTree } from './pdfPageTree';
import { parsePace } from './pdfLibPace.ts';
import { reportError } from '../telemetry/errorReport';
import { codeFailed } from '../telemetry/failed';
import { beaconMaintenanceTransport, reportMaintenanceEvent } from '../telemetry/maintenanceTelemetry';
import { pdfPageTreeFailed, pdfPageTreeRepaired } from '../telemetry/pageTreeEvents';
import { TOOL_PAGES, type ToolId } from '../app/toolIds';

type PdfLib = typeof import('@cantoo/pdf-lib');
type Doc = import('@cantoo/pdf-lib').PDFDocument;
type Input = File | Blob | ArrayBuffer | ArrayBufferView;

export type OpenPdfDocOptions = {
  /**
   * 'throw' (default): pdf-lib's own behaviour, an encrypted file throws.
   * 'ignore': open it anyway (an owner-only file loads, its streams stay encrypted, check `doc.isEncrypted`).
   * 'empty-password': like 'ignore', then an encrypted file is re-read with the empty password so an
   *   owner-password-only PDF opens decrypted; one that needs a real password stays the first read, `unlocked: false`.
   */
  encryption?: 'throw' | 'ignore' | 'empty-password';
  /** With 'empty-password': asked about the still-encrypted first read; false skips the retry. */
  shouldUnlock?: (encrypted: Doc) => boolean;
  /** Open with this password (an unlock). Overrides `encryption`. */
  password?: string;
  /**
   * Repair a lost /Pages, see the file comment. Reads the page count, so a file with no page list throws here; except
   * a file 'empty-password' could not unlock, which comes back as it is.
   */
  repair?: boolean;
  /** pdf-lib stamps a new Producer/ModDate on save unless this is false. Default: pdf-lib's (true). */
  updateMetadata?: boolean;
  /** Skip pdf-lib's per-object yielding: for read-only inspection, never for a document we will edit. */
  fast?: boolean;
  /** Default true. False keeps this open from reporting a page-tree or parse repair, for a second read of a file the tool's own open already reported. */
  report?: boolean;
};

export type OpenedPdfDoc = {
  doc: Doc;
  /** The bytes `doc` was read from: the repaired copy after a repair, else the input as a Uint8Array. */
  bytes: Uint8Array;
  repaired: boolean;
  /** Set with `repair`, unless 'empty-password' could not unlock the file. */
  pageCount: number | null;
  /** The first, still-encrypted read when 'empty-password' found an encrypted file, else null. */
  encrypted: Doc | null;
  /** 'empty-password': the empty password opened it. */
  unlocked: boolean;
};

// pdf-lib's own wording for a bad password ('Password incorrect', or 'NEEDS PASSWORD' for an empty one).
const isPasswordFailure = (error: unknown) => /password/i.test((error as Error)?.message ?? '');

export async function openPdfDoc(input: Input, options: OpenPdfDocOptions = {}): Promise<OpenedPdfDoc> {
  const bytes = await toBytes(input);
  try {
    return await open(bytes, options);
  } catch (error) {
    if (!isPdfLibParseError(error) || isPasswordFailure(error)) throw error;
    // A file pdf-lib cannot parse says what it looks like, so the next report shows its shape (Redact, 2026-12-15).
    const failure = new PdfParseFailed({ bytes, cause: error });
    const repaired = await openRepairedCopy(bytes, options, failure);
    if (repaired) return repaired;
    throw failure;
  }
}

/** Repair before falling back: every repair that applies, each on the previous one's output, loading after each until one opens. It reports what broke and what fixed it, once. */
async function openRepairedCopy(bytes: Uint8Array, options: OpenPdfDocOptions, failure: PdfParseFailed) {
  let current = bytes;
  const applied: string[] = [];
  for (const { name, apply } of PDF_REPAIRS) {
    const copy = apply(current);
    if (!copy) continue;
    current = copy;
    applied.push(name);
    try {
      const opened = await open(current, options);
      if (options.report !== false) reportError('pdf_tool_run', failure.add({ repaired_by: applied.join('+') }), 'pdf_repaired');
      // Page-tree recovery returns its own saved bytes; keep them, they carry the page tree the header-fixed copy lacks.
      return opened.repaired ? opened : { ...opened, bytes: current, repaired: true };
    } catch (error) {
      // expected: another parse failure means the damage is not all mended yet, so the next repair may finish it;
      // anything else (encryption, password, page tree) is the real outcome and is rethrown, as on the normal path.
      if (!isPdfLibParseError(error)) throw error;
    }
  }
  return null;
}

async function open(bytes: Uint8Array, options: OpenPdfDocOptions): Promise<OpenedPdfDoc> {
  const { encryption = 'throw', shouldUnlock, password, repair = false, updateMetadata, fast = false, report = true } = options;
  const lib = await getPdfLib();
  const base = {
    ...parsePace(),
    ...(updateMetadata === undefined ? {} : { updateMetadata }),
    ...(fast ? { parseSpeed: lib.ParseSpeeds.Fastest } : {}),
  };

  let doc: Doc;
  let encrypted: Doc | null = null;
  let unlocked = false;
  if (password !== undefined) {
    doc = await lib.PDFDocument.load(bytes, { ...base, password });
  } else if (encryption === 'throw') {
    doc = await lib.PDFDocument.load(bytes, base);
  } else {
    doc = await lib.PDFDocument.load(bytes, { ...base, ignoreEncryption: true });
    if (encryption === 'empty-password' && doc.isEncrypted && (shouldUnlock?.(doc) ?? true)) {
      encrypted = doc;
      try {
        doc = await lib.PDFDocument.load(bytes, { ...base, password: '' });
        unlocked = true;
      } catch (error) {
        // expected: a file that needs a real password is the person's file; keep the first read
        if (!isPasswordFailure(error)) throw error;
      }
    } else if (encryption === 'empty-password' && doc.isEncrypted) {
      encrypted = doc;
    }
  }

  repairQuietly(doc, lib);
  if (!repair) return { doc, bytes, repaired: false, pageCount: null, encrypted, unlocked };
  // 'empty-password' kept a read that still needs a real password: its pages are behind that password, so it is
  // handed back as it is, for the caller's `unlocked` check, rather than failing on a page list it cannot rebuild.
  if (encrypted && !unlocked) return { doc, bytes, repaired: false, pageCount: null, encrypted, unlocked };
  try {
    return { doc, bytes, repaired: false, pageCount: doc.getPageCount(), encrypted, unlocked };
  } catch (error) {
    // expected: a lost page list, which recoverPageTree rebuilds or throws for. A locked file whose list is itself
    // encrypted (object streams, PDK-242) is locked, not damaged.
    if (doc.isEncrypted) throw new lib.EncryptedPDFError();
    return { ...await recoverPageTree(doc, lib, { bytes, error, report }), encrypted, unlocked };
  }
}

/**
 * Repairs every open gets: a catalog without its /Type (pdf.js opens such a file, pdf-lib cannot use it), then broken
 * /Parent links. Both tolerate any damaged file, so a throw here is our bug: report it, the document stays as loaded.
 */
function repairQuietly(doc: Doc, lib: PdfLib) {
  try {
    repairCatalogType(doc, lib);
  } catch (error) {
    reportError('pdf_tool_run', codeFailed('PdfRepairCatalogType', error, { asset: 'pdf_lib' }), 'repair_catalog_type');
  }
  try {
    repairPageParents(doc, lib);
  } catch (error) {
    reportError('pdf_tool_run', codeFailed('PdfRepairPageParents', error, { asset: 'pdf_lib' }), 'repair_page_parents');
  }
}

/**
 * The island a page path mounts, in any language edition (`/sign/`, `/he/sign/`, `/prs-af/redact/`); undefined off
 * a tool page. The page-tree event names it (DEBT-55). It lives here, not in the telemetry every page loads, so
 * only a page that opens a PDF carries it.
 * @testSeam
 */
export function toolIdForPath(pathname: string): ToolId | undefined {
  const slug = /^\/(?:[a-z]{2,3}(?:-[a-z]{2,4})?\/)?([^/]+)\/?$/.exec(pathname)?.[1];
  return TOOL_PAGES.find((p) => p.slug === slug)?.id;
}

const pageTool = () => (typeof location === 'undefined' ? undefined : toolIdForPath(location.pathname));

/** Whole object streams pdf-lib could not read: every object inside one, the page list included, is missing. */
function unreadObjectStreams(doc: Doc, lib: PdfLib) {
  const latin1 = new TextDecoder('latin1');
  return doc.context.enumerateIndirectObjects().filter(([, object]) => {
    if (!(object instanceof lib.PDFInvalidObject)) return false;
    const raw = new Uint8Array(object.sizeInBytes());
    object.copyBytesInto(raw, 0);
    return /\/Type\s*\/ObjStm\b/.test(latin1.decode(raw.subarray(0, 512)));
  }).length;
}

/** The repaired document and its bytes; throws when the page list cannot be rebuilt. */
async function recoverPageTree(doc: Doc, lib: PdfLib, { bytes, error, report }: { bytes: Uint8Array; error: unknown; report: boolean }) {
  const lost = (facts: { shape: string; roots: string }) =>
    new PdfPageListLost({ bytes, cause: error, ...facts, unreadObjectStreams: unreadObjectStreams(doc, lib) });
  // No catalog at all (cut off, or inside an object stream pdf-lib could not read): nothing to diagnose or repoint.
  if (!(doc.catalog instanceof lib.PDFDict)) throw lost({ shape: 'no_catalog', roots: 'none' });
  const found = diagnosePageTree(doc, lib);
  if (!found) throw error;
  if (!repairPageTree(doc, lib)) {
    if (report) reportMaintenanceEvent(pdfPageTreeFailed(found.shape, found.roots, pageTool()), beaconMaintenanceTransport);
    throw lost(found);
  }
  const saved = await doc.save();
  // Counted only once the repaired bytes exist: a save that throws is a failure, reported by the caller.
  if (report) reportMaintenanceEvent(pdfPageTreeRepaired(found.shape, pageTool()), beaconMaintenanceTransport);
  return { doc, bytes: saved, repaired: true, pageCount: doc.getPageCount() };
}
