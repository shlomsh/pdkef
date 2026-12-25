import { getPdfLib } from '#lib/pdf/pdfLib.js';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { isEncryptedPdfError } from '#lib/pdf/encryptedPdfError.ts';
import { hasPdfHeader } from '#lib/pdf/pdfHeader.ts';
import { readPickedFile } from '#lib/files/readPickedFile.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';

// What the tool catches: the message is the line it announces, `cause` is the named error it reports.
// The names must stay off the browser's ignore list: 'SecurityError' is on it, and every Protect failure vanished.
export class ProtectFailed extends Error {
  constructor(message, cause) {
    super(message, { cause });
    this.name = 'ProtectFailed';
  }
}

export class UnlockFailed extends Error {
  constructor(message, cause) {
    super(message, { cause });
    this.name = 'UnlockFailed';
  }
}

// The person's typo, never reported.
export class WrongPasswordError extends UnlockFailed {
  constructor() {
    super('Incorrect password for this PDF.');
    this.name = 'WrongPasswordError';
  }
}

// The file would not open for a reason other than its password: damaged, or not a PDF.
export class UnreadablePdfError extends UnlockFailed {
  constructor(cause) {
    super('This file could not be unlocked. It may be damaged.', cause);
    this.name = 'UnreadablePdfError';
  }
}

class ProtectPdfARefused extends DocumentError {
  constructor(cause, facts) {
    super('ProtectPdfARefused', 'the file is PDF/A, which forbids encryption', facts, { cause });
  }
}

class ProtectFoundEncryption extends DocumentError {
  constructor(cause, facts) {
    super('ProtectFoundEncryption', 'the PDF library found encryption the protection check had not', facts, { cause });
  }
}

class UnlockEncryptionNotSupported extends DocumentError {
  constructor(cause, facts) {
    super('UnlockEncryptionNotSupported', 'the file is encrypted in a way our libraries cannot open', facts, { cause });
  }
}

class PickedPdfUnreadable extends DocumentError {
  constructor(tool, facts) {
    super(`${tool}PdfUnreadable`, 'the protection check could not read the picked PDF', facts);
  }
}

// pdf-lib's own wording for a bad password ('Password incorrect', or 'NEEDS PASSWORD' for an empty one).
const isPasswordFailure = (err) => /password/i.test(err?.message ?? '');

/** The Encrypt dictionary's handler and versions, or nothing when the file has none or cannot be parsed. */
async function encryptionFacts(bytes) {
  try {
    const { PDFDict, PDFName, PDFNumber } = await getPdfLib();
    const { doc } = await openPdfDoc(bytes, { encryption: 'ignore', updateMetadata: false, report: false });
    const dict = doc.context.lookup(doc.context.trailerInfo.Encrypt);
    if (!(dict instanceof PDFDict)) return undefined;
    const filter = dict.get(PDFName.of('Filter'));
    const numberOf = (key) => {
      const value = doc.context.lookup(dict.get(PDFName.of(key)));
      return value instanceof PDFNumber ? value.asNumber() : 'unknown';
    };
    return { filter: filter instanceof PDFName ? handlerWord(filter.asString().slice(1)) : 'unknown', v: numberOf('V'), r: numberOf('R') };
  } catch {
    // expected: these are extra facts, and the failure they describe is reported either way
    return undefined;
  }
}

/** The handler's name as a closed word: another maker's own could name a company. */
const handlerWord = (name) => (['Standard', 'Adobe.PubSec', 'Adobe.PPKLite', 'Adobe.Ps', 'EBX_HANDLER', 'FOPN_fLock'].includes(name) ? name : 'other');

// What pdf-lib opens: the Standard handler, V 1, 2, 4 or 5.
const isSupported = ({ filter, v }) => filter === 'Standard' && [1, 2, 4, 5].includes(v);

/** The unsupported-encryption error for a failed open, or null when the file's encryption is not the reason. */
export async function unsupportedEncryption(cause, bytes) {
  const found = await encryptionFacts(bytes);
  return found && !isSupported(found) ? new UnlockEncryptionNotSupported(cause, { bytes: bytes.byteLength, pages: 'unknown', ...found }) : null;
}

/**
 * The report for a file the protection check called unreadable. Null for a file with no `%PDF-` at all:
 * no reader can open it, so it is the person's file. `tool` starts the name.
 */
export async function unreadablePick(tool, buffer) {
  const bytes = new Uint8Array(buffer);
  if (!hasPdfHeader(bytes)) return null;
  const tail = new TextDecoder('latin1').decode(bytes.subarray(-1024));
  const facts = { bytes: bytes.byteLength, pages: 'unknown', has_eof: tail.includes('%%EOF') };
  const found = await encryptionFacts(bytes);
  if (found && !isSupported(found)) return new UnlockEncryptionNotSupported(undefined, { ...facts, ...found });
  return new PickedPdfUnreadable(tool, { ...facts, ...found });
}

// The page count as a fact: a metadata getter may throw, and a report must not.
const pageCountOf = (doc) => {
  try {
    return doc.getPageCount();
  } catch {
    // expected: a page count that cannot be read is written as unknown
    return 'unknown';
  }
};

// A file that cannot be read is reported by readPickedFile; the tool still shows its own failure line.
const readFor = (file, tool, Failed, message) => readPickedFile(file, tool).catch((err) => { throw new Failed(message, err); });

// Decrypts a password-protected PDF and returns an unencrypted copy as a Blob.
// An owner-password-only file opens with an empty password.
export async function unlockPdf(file, password) {
  const bytes = await readFor(file, 'Unlock', UnlockFailed, 'This file could not be unlocked.');
  // Outside the try below, whose catch means "wrong password": a failure to
  // load pdf-lib itself must not be reported as a bad password.
  await getPdfLib();

  let pdfDoc;
  try {
    // repair: save() counts the pages, so a page list the latest revision lost is rebuilt first (DEBT-55).
    ({ doc: pdfDoc } = await openPdfDoc(bytes, { password, repair: true }));
  } catch (err) {
    if (isPasswordFailure(err)) throw new WrongPasswordError();
    const facts = { bytes: bytes.byteLength, pages: 'unknown', stage: 'open' };
    throw new UnreadablePdfError((await unsupportedEncryption(err, new Uint8Array(bytes))) ?? documentFailed('UnlockOpen', err, facts));
  }

  try {
    return new Blob([await pdfDoc.save()], { type: 'application/pdf' });
  } catch (err) {
    throw new UnlockFailed('This file could not be unlocked.', documentFailed('UnlockSave', err, { bytes: bytes.byteLength, pages: pageCountOf(pdfDoc), stage: 'save' }));
  }
}

// Encrypts a PDF with a password and returns it as a Blob.
export async function protectPdf(file, password) {
  const bytes = await readFor(file, 'Protect', ProtectFailed, 'Failed to protect the PDF.');
  // Outside the try below for the same reason as in unlockPdf: its catch
  // blames an already-encrypted file, which a chunk-load failure is not.
  await getPdfLib();

  let pdfDoc;
  try {
    ({ doc: pdfDoc } = await openPdfDoc(bytes, { repair: true })); // as in unlockPdf (DEBT-55)
  } catch (err) {
    const facts = { bytes: bytes.byteLength, pages: 'unknown', stage: 'open' };
    if (isEncryptedPdfError(err)) {
      const found = await encryptionFacts(new Uint8Array(bytes));
      throw new ProtectFailed('Failed to protect PDF. It might already be encrypted.', new ProtectFoundEncryption(err, { ...facts, ...found }));
    }
    // Not encrypted: the file would not open (a page list that cannot be rebuilt, say), so say only that Protect failed.
    throw new ProtectFailed('Failed to protect the PDF.', documentFailed('ProtectOpen', err, facts));
  }

  let stage = 'encrypt';
  try {
    pdfDoc.encrypt({ userPassword: password, ownerPassword: password });
    stage = 'save';
    const protectedBytes = await pdfDoc.save();
    return new Blob([protectedBytes], { type: 'application/pdf' });
  } catch (err) {
    const facts = { bytes: bytes.byteLength, pages: pageCountOf(pdfDoc), stage };
    const named = /PDF\/A/.test(err?.message) ? new ProtectPdfARefused(err, facts) : documentFailed('ProtectSave', err, facts);
    throw new ProtectFailed('Failed to protect the PDF.', named);
  }
}
