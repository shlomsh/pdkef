import { getPdfLib } from '#lib/pdf/pdfLib.js';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { isEncryptedPdfError } from '#lib/pdf/encryptedPdfError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { exportFailed } from '#lib/pdf/fileFailed.ts';

export class SecurityError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'SecurityError';
  }
}

export class WrongPasswordError extends SecurityError {
  constructor() {
    super('Incorrect password for this PDF.');
    this.name = 'WrongPasswordError';
  }
}

// The file would not open for a reason other than its password: damaged, or not a PDF.
// `cause` is what pdf-lib threw: the report names that, since this wrapper says nothing about where it broke.
export class UnreadablePdfError extends SecurityError {
  constructor(cause) {
    super('This file could not be unlocked. It may be damaged.', { cause });
    this.name = 'UnreadablePdfError';
  }
}

// pdf-lib's own wording for a bad password ('Password incorrect', or 'NEEDS PASSWORD' for an empty one).
const isPasswordFailure = (err) => /password/i.test(err?.message ?? '');

// Decrypts a password-protected PDF and returns an unencrypted copy as a Blob.
// An owner-password-only file opens with an empty password.
export async function unlockPdf(file, password) {
  const bytes = await file.arrayBuffer();
  // Outside the try below, whose catch means "wrong password": a failure to
  // load pdf-lib itself must not be reported as a bad password.
  await getPdfLib();

  let pdfDoc;
  try {
    // repair: save() counts the pages, so a page list the latest revision lost is rebuilt first (DEBT-55).
    ({ doc: pdfDoc } = await openPdfDoc(bytes, { password, repair: true }));
  } catch (err) {
    throw isPasswordFailure(err) ? new WrongPasswordError() : new UnreadablePdfError(err);
  }

  const unlockedBytes = await pdfDoc.save();
  return new Blob([unlockedBytes], { type: 'application/pdf' });
}

// The page count as a fact, or none: a metadata getter may throw, and a report must not.
const pageCountOf = (doc) => {
  try {
    return { pages: doc.getPageCount() };
  } catch {
    // expected: a page count that cannot be read is left out of the report, which then says only what it knows
    return {};
  }
};

// Encrypts a PDF with a password and returns it as a Blob.
export async function protectPdf(file, password) {
  const bytes = await file.arrayBuffer();
  // Outside the try below for the same reason as in unlockPdf: its catch
  // blames an already-encrypted file, which a chunk-load failure is not.
  await getPdfLib();

  let pdfDoc;
  try {
    ({ doc: pdfDoc } = await openPdfDoc(bytes, { repair: true })); // as in unlockPdf (DEBT-55)
  } catch (err) {
    if (isEncryptedPdfError(err)) throw new SecurityError('Failed to protect PDF. It might already be encrypted.');
    // Not encrypted: the file would not open (a page list that cannot be rebuilt, say), so say only that Protect failed.
    throw new SecurityError('Failed to protect the PDF.', { cause: err });
  }

  try {
    pdfDoc.encrypt({ userPassword: password, ownerPassword: password });
    const protectedBytes = await pdfDoc.save();
    return new Blob([protectedBytes], { type: 'application/pdf' });
  } catch (err) {
    reportError('pdf_tool_run', exportFailed(err, { bytes: bytes.byteLength, ...pageCountOf(pdfDoc) }), 'protect');
    throw new SecurityError('Failed to protect the PDF.');
  }
}
