import { CodeError, DocumentError } from '../telemetry/diagnosedError.ts';
import type { Facts } from '../telemetry/diagnosedError.ts';

/** Opening a PDF (pdf.js import, parse or permissions) hit its time limit. `purpose` is a code-shaped name for the caller. */
export class PdfOpenTimedOut extends DocumentError {
  declare readonly limitMs: number;

  constructor({ purpose, limitMs, bytes, stage, restored, taskStarted }: {
    purpose: string;
    limitMs: number;
    bytes: number;
    stage?: string;
    restored?: boolean;
    taskStarted?: boolean;
  }) {
    super(
      'PdfOpenTimedOut',
      `PDF open for ${purpose} hit its time limit`,
      {
        purpose,
        bytes,
        pages: 'unknown',
        ...(stage !== undefined ? { stage } : {}),
        ...(restored !== undefined ? { restored } : {}),
        ...(taskStarted !== undefined ? { task_started: taskStarted } : {}),
      },
      { limitMs },
    );
  }
}

/**
 * PDK-177: pdf.js's own code file did not load at a file open, and the reload path did not take it (a second failure
 * inside its window, an update hold, a tab that cannot keep the reload record). Ours, so the report has frames and says how long it waited and what the
 * network was doing; the browser's own error stays its `cause`. The file was never read, so not a DocumentError.
 */
export class PdfjsImportFailed extends CodeError {
  constructor(cause: Error, facts: Facts) {
    super('PdfjsImportFailed', "pdf.js's code did not load", { asset: 'pdfjs', ...facts }, { cause });
  }
}

/**
 * A step that needs pdf.js ran while an earlier wait on its import had already run out and the download was still on
 * its way (`stuckPdfjsImport`), so it failed at once instead of waiting again. Ours, with that timeout as its `cause`:
 * the timeout was reported where it ran out, with the stack and facts of the wait that hit it.
 */
export class PdfjsImportStuck extends CodeError {
  constructor(cause: PdfOpenTimedOut, facts: Facts) {
    super('PdfjsImportStuck', "pdf.js's code was still on its way", { asset: 'pdfjs', ...facts }, { cause });
  }
}

// pdf-lib's errors for a file it cannot parse (they carry their real names since pdfLib.js names them).
const PARSE_ERRORS = new Set([
  'NumberParsingError', 'PDFParsingError', 'PDFObjectParsingError', 'PDFInvalidObjectParsingError', 'PDFStreamParsingError',
  'NextByteAssertionError', 'UnbalancedParenthesisError', 'StalledParserError', 'MissingKeywordError', 'ReparseError',
]);

/** Whether pdf-lib threw this because it could not parse the file. Pure. */
export function isPdfLibParseError(error: unknown): boolean {
  return error instanceof Error && PARSE_ERRORS.has(error.name);
}

const latin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

/** Program families, first match wins, so a specific name sits before the general one it contains. Only the token is ever sent. */
const MAKER_FAMILIES: readonly (readonly [string, RegExp])[] = [
  ['adobe_scan', /Adobe Scan/i],
  ['google_docs', /Google Docs/i],
  ['microsoft_print', /Microsoft: Print To PDF/i],
  ['word', /Microsoft.*Word/i],
  ['excel', /Microsoft.*Excel/i],
  ['powerpoint', /Microsoft.*PowerPoint/i],
  ['acrobat', /Acrobat|Adobe PDF Library|Distiller/i],
  ['libreoffice', /LibreOffice|OpenOffice/i],
  ['chrome', /Skia\/PDF|Chrom/i],
  ['safari_quartz', /Quartz PDFContext|macOS|Mac OS X/i],
  ['ghostscript', /Ghostscript/i],
  ['itext', /iText/i],
  ['pdfium', /PDFium/i],
  ['pdf_lib', /pdf-lib/i],
  ['wkhtmltopdf', /wkhtmltopdf/i],
  ['tcpdf', /TCPDF/i],
  ['fpdf', /\bFPDF/i],
  ['reportlab', /ReportLab/i],
  ['prince', /\bPrince\b/i],
  ['latex', /pdfTeX|LuaTeX|XeTeX|dvipdfm/i],
  ['camscanner', /CamScanner/i],
  ['scansnap', /ScanSnap/i],
  ['genius_scan', /Genius Scan/i],
  ['ilovepdf', /iLovePDF/i],
  ['smallpdf', /Smallpdf/i],
  ['sejda', /Sejda/i],
  ['foxit', /Foxit/i],
  ['nitro', /Nitro/i],
  ['pdfsam', /PDFsam/i],
  ['canon', /\bCanon\b/i],
  ['hp', /\bHP\b|Hewlett/i],
  ['epson', /\bEpson\b/i],
  ['xerox', /\bXerox\b/i],
  ['ricoh', /\bRicoh\b/i],
  ['kyocera', /\bKyocera\b/i],
  ['brother', /\bBrother\b/i],
  ['sharp', /\bSharp\b/i],
  ['konica', /\bKonica\b/i],
];

/** Which program family wrote a literal-string entry (`/Producer (...)`) in the file's first and last 64 KiB: a name from MAKER_FAMILIES, `other`, or nothing. The string itself never leaves here, it can hold a person's file name. Pure. */
function makerFamily(bytes: Uint8Array, key: 'Producer' | 'Creator'): string | undefined {
  const window = 64 * 1024;
  const text = bytes.byteLength <= 2 * window ? latin1(bytes) : `${latin1(bytes.subarray(0, window))}\n${latin1(bytes.subarray(bytes.byteLength - window))}`;
  // A literal string up to 200 characters: any escaped character, or any character but the closing parenthesis.
  const found = new RegExp(`/${key}\\s*\\(((?:\\\\[\\s\\S]|[^\\\\)]){0,200})\\)`).exec(text);
  const raw = found?.[1]?.trim();
  if (!raw) return undefined;
  return MAKER_FAMILIES.find(([, pattern]) => pattern.test(raw))?.[0] ?? 'other';
}

/** What the file's first and last few KiB say about its structure: markers and keywords only, never content. Pure. */
function shapeOf(bytes: Uint8Array) {
  const head = latin1(bytes.subarray(0, 1024));
  const tail = latin1(bytes.subarray(Math.max(0, bytes.byteLength - 4096)));
  const header = /%PDF-(\d\.\d)?/.exec(head);
  return {
    bytes: bytes.byteLength,
    version: header ? (header[1] ?? 'none') : 'missing',
    binary_marker: /%PDF-[^\r\n]*[\r\n]+%[\x80-\xff]{4}/.test(head),
    xref: /(?:^|[^t])xref\s*[\r\n]/.test(tail) ? 'table' : /\/Type\s*\/XRef\b/.test(tail) ? 'stream' : 'none',
    startxref: /startxref\s+\d+/.test(tail),
    eof: tail.includes('%%EOF'),
  };
}

/** The header region, where the repairs live: an exact position there says nothing about the file's size. */
const HEADER_REGION = 4096;

/** Past the header region an exact offset near the end reveals the file's size, so say how far along it is instead. */
function positionFacts(line: number, offset: number, byteLength: number): Facts {
  if (offset < HEADER_REGION) return { at_line: line, at_offset: offset };
  return { at_pct: Math.min(100, Math.round((offset / Math.max(1, byteLength)) * 100)) };
}

/** pdf-lib could not parse a PDF (pdf.js may still open it). Keeps pdf-lib's error as its cause. */
export class PdfParseFailed extends DocumentError {
  constructor({ bytes, cause }: { bytes: Uint8Array; cause: unknown }) {
    const at = cause instanceof Error ? /\(line:(\d+) col:(\d+) offset=(\d+)\)/.exec(cause.message) : null;
    const producerFamily = makerFamily(bytes, 'Producer');
    const creatorFamily = makerFamily(bytes, 'Creator');
    super(
      'PdfParseFailed',
      'pdf-lib could not parse the PDF',
      {
        ...(cause instanceof Error ? { library_error: cause.name } : {}),
        ...(at ? positionFacts(Number(at[1]), Number(at[3]), bytes.byteLength) : {}),
        ...shapeOf(bytes),
        pages: 'unknown',
        ...(producerFamily ? { producer_family: producerFamily } : {}),
        ...(creatorFamily ? { creator_family: creatorFamily } : {}),
      },
      { cause },
    );
  }
}

/** Whether `/Encrypt` appears in the file's first or last 64 KiB, where trailers are. pdf-lib can miss it when a trailer did not parse. Pure. */
function mentionsEncrypt(bytes: Uint8Array): boolean {
  const window = 64 * 1024;
  return [bytes.subarray(0, window), bytes.subarray(Math.max(0, bytes.byteLength - window))].some((part) => /\/Encrypt\b/.test(latin1(part)));
}

/**
 * pdf-lib opened the file but its page list is gone and could not be rebuilt. Says what the file looks like, so a report
 * tells a download cut short (`eof: false`) from a file only pdf-lib cannot read (`unread_object_streams`): PDK-242
 * had neither. Keeps pdf-lib's error as its cause.
 */
export class PdfPageListLost extends DocumentError {
  constructor({ bytes, cause, shape, roots, unreadObjectStreams }: {
    bytes: Uint8Array;
    cause: unknown;
    shape: string;
    roots: string;
    unreadObjectStreams: number;
  }) {
    const producerFamily = makerFamily(bytes, 'Producer');
    super(
      'PdfPageListLost',
      "the PDF's page list could not be read",
      {
        pages: 'unknown', // the page list is what was lost
        shape,
        roots,
        unread_object_streams: unreadObjectStreams,
        mentions_encrypt: mentionsEncrypt(bytes),
        ...shapeOf(bytes),
        ...(producerFamily ? { producer_family: producerFamily } : {}),
      },
      { cause },
    );
  }
}
