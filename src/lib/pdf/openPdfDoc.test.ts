import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openPdfDoc, toolIdForPath } from './openPdfDoc';
import { catalogWithoutType, healthy, noPagesKey, withLaterRevisionLostPages } from '../../test/support/pdfPageTreeFixtures';

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../__fixtures__/encrypted/${name}.pdf`, import.meta.url)));

// A file whose page list is lost and whose trailer names an /Encrypt dictionary: pdf-lib opens it with
// ignoreEncryption, reports isEncrypted, and the one surviving /Pages root would repair it.
const encryptedNoPages = () => {
  const plain = new TextDecoder('latin1').decode(noPagesKey());
  const withEncrypt = plain.replace('endobj\nxref', 'endobj\n6 0 obj\n<< /Filter /Standard /V 1 /R 2 /P -4 >>\nendobj\nxref').replace('/Root 1 0 R', '/Root 1 0 R /Encrypt 6 0 R');
  return Uint8Array.from(withEncrypt, (c) => c.charCodeAt(0));
};

// The header repair rewrites the version in place; the bytes are handled one per char, since TextDecoder('latin1') is windows-1252.
const withoutVersion = (bytes: Uint8Array) => {
  const text = Array.from(bytes, (b) => String.fromCharCode(b)).join('').replace(/^%PDF-\d\.\d/, '%PDF-');
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
};

describe('openPdfDoc', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens a plain PDF from a File, reading the same bytes', async () => {
    const opened = await openPdfDoc(new File([healthy() as BlobPart], 'a.pdf'));
    expect(opened.doc.getPageCount()).toBe(3);
    expect(opened.repaired).toBe(false);
    expect(opened.pageCount).toBeNull();
  });

  // Production, Compress, 2026-12-15: `this.catalog.Pages is not a function` from getPageCount and from save.
  it('opens a file whose catalog has no /Type, and saves it with one', async () => {
    const { doc } = await openPdfDoc(catalogWithoutType());
    expect(doc.getPageCount()).toBe(3);
    const saved = new TextDecoder('latin1').decode(await doc.save({ useObjectStreams: false }));
    expect(saved).toMatch(/\/Type \/Catalog/);
    expect((await openPdfDoc(new TextEncoder().encode(saved))).doc.getPageCount()).toBe(3);
  });

  it('turns a file pdf-lib cannot parse into a PdfParseFailed that keeps pdf-lib\'s error and says the file\'s shape', async () => {
    // No version (header_version fixes that), and an earlier startxref with no number while the last one has its number
    // (startxref only mends the last one): after both repairs pdf-lib still fails on the first, so none of them opens it.
    const bytes = new TextEncoder().encode('%PDF-\n1 0 obj\n<<>>\nendobj\nstartxref\nendobj\nstartxref\n0\n%%EOF');
    const error = await openPdfDoc(bytes).catch((e: unknown) => e) as Error & { facts: Record<string, unknown> };
    expect(error.name).toBe('PdfParseFailed');
    expect((error.cause as Error).name).toBe('NumberParsingError');
    expect(error.facts).toMatchObject({ library_error: 'NumberParsingError', version: 'none', eof: true });
  });

  // A header that lost its version AND an encrypted file: after the header repair, the encryption error is the
  // real outcome, so the person still reaches Unlock rather than a parse failure.
  it('after a repair, an encrypted file gives the encryption error, not PdfParseFailed', async () => {
    const error = await openPdfDoc(withoutVersion(fixture('owner-only'))).catch((e: unknown) => e) as Error;
    expect(error.name).toBe('EncryptedPDFError');
  });

  it('throws on an encrypted file by default, opens it with "ignore"', async () => {
    await expect(openPdfDoc(fixture('owner-only'))).rejects.toThrow();
    expect((await openPdfDoc(fixture('owner-only'), { encryption: 'ignore' })).doc.isEncrypted).toBe(true);
  });

  it('"empty-password" opens an owner-only file decrypted and keeps the encrypted first read', async () => {
    const opened = await openPdfDoc(fixture('owner-only'), { encryption: 'empty-password' });
    expect(opened.unlocked).toBe(true);
    expect(opened.encrypted?.isEncrypted).toBe(true);
  });

  it('"empty-password" keeps the first read when a real password is needed, or when shouldUnlock says no', async () => {
    const locked = await openPdfDoc(fixture('needs-password'), { encryption: 'empty-password' });
    expect(locked.unlocked).toBe(false);
    expect(locked.encrypted).toBe(locked.doc);
    const declined = await openPdfDoc(fixture('owner-only'), { encryption: 'empty-password', shouldUnlock: () => false });
    expect(declined.unlocked).toBe(false);
    expect(declined.encrypted).toBe(declined.doc);
  });

  it('repairs a lost page tree only with `repair`', async () => {
    const lost = noPagesKey();
    const fixed = await openPdfDoc(lost, { repair: true });
    expect(fixed.repaired).toBe(true);
    expect(fixed.pageCount).toBe(3);
    const plain = await openPdfDoc(healthy(), { repair: true });
    expect(plain.pageCount).toBe(3);
    expect(plain.repaired).toBe(false);
    const opened = await openPdfDoc(lost);
    expect(() => opened.doc.getPageCount()).toThrow();
  });

  it('"empty-password" rethrows a real parse error from the retry, and only swallows a password failure', async () => {
    // An owner-only file whose /Encrypt names an algorithm pdf-lib cannot run: the first read ignores
    // encryption and passes, the empty-password retry throws an error that is not about a password.
    const unsupported = fixture('owner-only');
    const text = Buffer.from(unsupported).toString('latin1');
    expect(text.split('/V 5')).toHaveLength(2);
    const damaged = new Uint8Array(Buffer.from(text.replace('/V 5', '/V 9'), 'latin1'));
    expect((await openPdfDoc(damaged, { encryption: 'ignore' })).doc.isEncrypted).toBe(true);
    await expect(openPdfDoc(damaged, { encryption: 'empty-password' })).rejects.toThrow('unsupported encryption algorithm');
    // A real user password: the retry fails with pdf-lib's own password error, which is swallowed.
    await expect(openPdfDoc(fixture('needs-password'), { password: '' })).rejects.toThrow(/password/i);
    expect((await openPdfDoc(fixture('needs-password'), { encryption: 'empty-password' })).unlocked).toBe(false);
  });

  it('"empty-password" with `repair` hands back a file that needs a real password as it is, even when its page list is lost', async () => {
    const locked = withLaterRevisionLostPages(fixture('needs-password'));
    expect((await openPdfDoc(locked, { encryption: 'ignore' })).doc.isEncrypted).toBe(true);
    const opened = await openPdfDoc(locked, { encryption: 'empty-password', repair: true });
    expect(opened).toMatchObject({ unlocked: false, repaired: false, pageCount: null });
    expect(opened.encrypted).toBe(opened.doc);
  });

  it('leaves an encrypted file with a lost page tree to the encryption gate: it throws, it is not repaired', async () => {
    const opened = await openPdfDoc(encryptedNoPages(), { encryption: 'ignore' });
    expect(opened.doc.isEncrypted).toBe(true);
    await expect(openPdfDoc(encryptedNoPages(), { encryption: 'ignore', repair: true })).rejects.toThrow();
  });
});

describe('toolIdForPath (DEBT-55)', () => {
  it('names the island of a tool page in any edition, and nothing off a tool page', () => {
    expect(toolIdForPath('/sign/')).toBe('sign');
    expect(toolIdForPath('/he/sign/')).toBe('sign');
    expect(toolIdForPath('/fil/merge/')).toBe('merge');
    expect(toolIdForPath('/prs-af/redact/')).toBe('redact');
    expect(toolIdForPath('/zh-hans/compress/')).toBe('compress');
    expect(toolIdForPath('/rotate-pdf/')).toBe('edit-pdf');
    expect(toolIdForPath('/extract-pdf-pages/')).toBe('split');
    expect(toolIdForPath('/compress-image/')).toBe('compress-image');
    expect(toolIdForPath('/')).toBeUndefined();
    expect(toolIdForPath('/drive/')).toBeUndefined();
    expect(toolIdForPath('/blog/sign/')).toBeUndefined();
  });
});
