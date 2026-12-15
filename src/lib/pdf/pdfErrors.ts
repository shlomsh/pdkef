import { DocumentError } from '../telemetry/diagnosedError.ts';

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
        ...(stage !== undefined ? { stage } : {}),
        ...(restored !== undefined ? { restored } : {}),
        ...(taskStarted !== undefined ? { task_started: taskStarted } : {}),
      },
      { limitMs },
    );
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

/** pdf-lib could not parse a PDF (pdf.js may still open it). Keeps pdf-lib's error as its cause. */
export class PdfParseFailed extends DocumentError {
  constructor({ bytes, cause }: { bytes: Uint8Array; cause: unknown }) {
    const at = cause instanceof Error ? /\(line:(\d+) col:(\d+) offset=(\d+)\)/.exec(cause.message) : null;
    super(
      'PdfParseFailed',
      'pdf-lib could not parse the PDF',
      {
        ...(cause instanceof Error ? { library_error: cause.name } : {}),
        ...(at ? { at_line: Number(at[1]), at_col: Number(at[2]), at_offset: Number(at[3]) } : {}),
        ...shapeOf(bytes),
      },
      { cause },
    );
  }
}
