import fs from 'fs';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { PDFDocument, PDFName, PDFString, PDFHexString, PDFInvalidObject } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { probeEncryption } from '#lib/pdf/pdfEncryption.ts';
import { unlockPdf, protectPdf, WrongPasswordError, ProtectFailed, UnreadablePdfError } from './security.js';
import { laterRevisionLostPages, noRoot, withLaterRevisionLostPages } from '../../../test/support/pdfPageTreeFixtures.ts';


describe('security.js', () => {
  function getFixtureFile(name = 'num-1.pdf') {
    const filePath = path.resolve(__dirname, '../../../lib/__fixtures__', name);
    const buffer = fs.readFileSync(filePath);
    return new File([buffer], name, { type: 'application/pdf' });
  }

  async function createEncryptedPdfBlob(password, saveOptions = {}) {
    const file = getFixtureFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const doc = await PDFDocument.load(bytes);
    doc.encrypt({ userPassword: password, ownerPassword: password });
    const encryptedBytes = await doc.save(saveOptions);
    return new Blob([encryptedBytes], { type: 'application/pdf' });
  }

  // Everything a reader shows: page text, the title and the form fields' names and values.
  async function readWithPdfjs(bytes, password) {
    const loadingTask = pdfjs.getDocument({ data: new Uint8Array(bytes).slice(), password, useWorkerFetch: false, isEvalSupported: false });
    const pdf = await loadingTask.promise;
    const pages = [];
    const fields = {};
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      pages.push((await page.getTextContent()).items.map((item) => item.str).join(' ').trim());
      const annotations = await page.getAnnotations();
      for (const a of annotations) if (a.fieldName) fields[a.fieldName] = a.fieldValue;
    }
    const { info } = await pdf.getMetadata();
    await loadingTask.destroy();
    return { pages, title: info.Title, fields };
  }

  const legacyPdfjs = () => pdfjs;
  const probe = (file) => file.arrayBuffer().then((bytes) => probeEncryption(bytes, legacyPdfjs));
  function encryptedFixture(name) {
    const buffer = fs.readFileSync(path.resolve(__dirname, '../../../lib/__fixtures__/encrypted', `${name}.pdf`));
    return new File([buffer], `${name}.pdf`, { type: 'application/pdf' });
  }

  it('protects an unencrypted PDF and text survives round trip', async () => {
    const file = getFixtureFile();
    
    const protectedBlob = await protectPdf(file, 'newpass');
    expect(protectedBlob).toBeInstanceOf(Blob);

    const protectedFile = new File([protectedBlob], 'protected.pdf', { type: 'application/pdf' });
    expect(await probe(protectedFile)).toBe('needs-password');

    // Now unlock and assert the text survives
    const unlockedBlob = await unlockPdf(protectedFile, 'newpass');
    const { pages } = await readWithPdfjs(new Uint8Array(await unlockedBlob.arrayBuffer()));
    expect(pages[0]).toBe('1');
  });

  // What a person sees: lock a file, unlock it with the same password, and
  // the result opens elsewhere with every page, its text, its title and its
  // form fields intact. Read with pdf.js, not pdf-lib, so the writer is never
  // also the judge. A file saved without object streams leaves strings as
  // top-level objects, which is where both directions go wrong.
  it.each([
    ['with object streams', true],
    ['without object streams', false],
  ])('a protected file unlocks with the same password into the same document (%s)', async (_, useObjectStreams) => {
    const doc = await PDFDocument.load(await getFixtureFile('three-page-header.pdf').arrayBuffer());
    doc.setTitle('Quarterly report');
    const field = doc.getForm().createTextField('full_name');
    field.setText('Dana Levi');
    field.addToPage(doc.getPage(0), { x: 40, y: 40, width: 200, height: 20 });
    const original = await doc.save({ useObjectStreams });

    const protectedFile = new File([await protectPdf(new File([original], 'a.pdf'), 'test123')], 'a_protected.pdf');
    const unlocked = new Uint8Array(await (await unlockPdf(protectedFile, 'test123')).arrayBuffer());

    const before = await readWithPdfjs(original);
    expect(before.fields).toEqual({ full_name: 'Dana Levi' });
    expect(await readWithPdfjs(unlocked)).toEqual(before);
  });

  // A real government form (xref and object streams, 5 pages): its unlocked
  // copy would not open at all. The bytes are the Sign corpus's, read in place.
  it('a real form protected and unlocked with the same password still opens, page for page', async () => {
    const formPath = path.resolve(__dirname, '../../sign/lib/fields/corpus/scoring/forms/thai-pnd90-2565.pdf');
    const original = fs.readFileSync(formPath);

    const protectedFile = new File([await protectPdf(new File([original], 'form.pdf'), 'test123')], 'form_protected.pdf');
    const unlocked = new Uint8Array(await (await unlockPdf(protectedFile, 'test123')).arrayBuffer());

    expect(await readWithPdfjs(unlocked)).toEqual(await readWithPdfjs(original));
  }, 30000);

  it('reports a failed protect with the file size and page count in bands (PDK-168)', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real file makes pdf-lib's encrypt throw once the document loaded
    const encrypt = vi.spyOn(PDFDocument.prototype, 'encrypt').mockImplementation(() => { throw new RangeError('boom'); });
    try {
      const error = await protectPdf(getFixtureFile(), 'pw').catch((err) => err);
      expect(error).toBeInstanceOf(ProtectFailed);
      expect(error.cause).toMatchObject({ name: 'ProtectSaveCodeBroke' });
      expect(diagnosisOf(error.cause)?.facts).toMatchObject({ bytes: 'under_1mb', pages: '1', stage: 'encrypt', failed_with: 'RangeError' });
    } finally {
      encrypt.mockRestore();
    }

  });

  it('names a PDF/A file, which forbids encryption', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.convertToPDFA();
    const file = new File([await doc.save()], 'archive.pdf', { type: 'application/pdf' });
    const error = await protectPdf(file, 'pw').catch((err) => err);
    expect(error.cause).toMatchObject({ name: 'ProtectPdfARefused' });
  });

  it('names an encryption it cannot open, with the handler and versions', async () => {
    const bytes = new Uint8Array(await (await createEncryptedPdfBlob('secret', { useObjectStreams: false })).arrayBuffer());
    const text = Buffer.from(bytes).toString('latin1');
    const file = new File([Buffer.from(text.replace('/Filter /Standard', '/Filter /Adobe.Ps'), 'latin1')], 'other.pdf', { type: 'application/pdf' });
    const error = await unlockPdf(file, 'secret').catch((err) => err);
    expect(error.cause).toMatchObject({ name: 'UnlockEncryptionNotSupported' });
    expect(diagnosisOf(error.cause)?.facts).toMatchObject({ filter: 'Adobe.Ps' });
  });

  it('fails to protect an already encrypted PDF', async () => {
    const blob = await createEncryptedPdfBlob('secret');
    const file = new File([blob], 'test.pdf', { type: 'application/pdf' });
    
    await expect(protectPdf(file, 'newpass')).rejects.toThrow(ProtectFailed);
  });

  it('unlocks an encrypted PDF with correct password', async () => {
    const blob = await createEncryptedPdfBlob('secret');
    const file = new File([blob], 'test.pdf', { type: 'application/pdf' });
    
    const unlockedBlob = await unlockPdf(file, 'secret');
    expect(unlockedBlob).toBeInstanceOf(Blob);

    const unlockedFile = new File([unlockedBlob], 'unlocked.pdf', { type: 'application/pdf' });
    expect(await probe(unlockedFile)).toBe('open');

    const { pages } = await readWithPdfjs(new Uint8Array(await unlockedBlob.arrayBuffer()));
    expect(pages[0]).toBe('1');
  });

  it('fails to unlock an encrypted PDF with wrong password', async () => {
    const blob = await createEncryptedPdfBlob('secret');
    const file = new File([blob], 'test.pdf', { type: 'application/pdf' });
    
    await expect(unlockPdf(file, 'wrong')).rejects.toThrow(WrongPasswordError);
  });

  it('unlocks an owner-password-only file with an empty password', async () => {
    const file = encryptedFixture('owner-only');
    expect(await probe(file)).toBe('owner-restricted');

    const unlocked = await unlockPdf(file, '');
    expect(await probe(new File([unlocked], 'u.pdf'))).toBe('open');
  });

  it('unlocks the needs-password fixture with its password and not without', async () => {
    const file = encryptedFixture('needs-password');
    const unlocked = await unlockPdf(file, 'u');
    expect(await probe(new File([unlocked], 'u.pdf'))).toBe('open');

    await expect(unlockPdf(file, 'wrong')).rejects.toThrow(WrongPasswordError);
    await expect(unlockPdf(file, '')).rejects.toThrow(WrongPasswordError);
  });

  it('tells a damaged file from a wrong password', async () => {
    const junk = new File([new Uint8Array([1, 2, 3, 4])], 'junk.pdf', { type: 'application/pdf' });
    const error = await unlockPdf(junk, 'anything').catch((err) => err);
    expect(error).toBeInstanceOf(UnreadablePdfError);
    expect(error).not.toBeInstanceOf(WrongPasswordError);
    expect(error.message).toBe('This file could not be unlocked. It may be damaged.');
    // The report names what pdf-lib threw, not this wrapper (DEBT-34).
    expect(error.cause).toBeInstanceOf(Error);
  });

  async function protectedWith(entries) {
    const file = getFixtureFile();
    const doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()));
    entries(doc);
    const withExtra = new File([await doc.save()], 'extra.pdf', { type: 'application/pdf' });
    const blob = await protectPdf(withExtra, 'pw');
    return { blob, bytes: Buffer.from(await blob.arrayBuffer()).toString('latin1') };
  }

  it('encrypts strings inside a stream dictionary and decrypts them on unlock', async () => {
    const { blob, bytes } = await protectedWith((doc) => {
      const ref = doc.context.register(doc.context.flateStream('x', { Foo: PDFString.of('hello') }));
      doc.catalog.set(PDFName.of('TestStream'), ref);
    });
    expect(bytes).not.toContain('(hello)');
    const unlocked = await unlockPdf(new File([blob], 'p.pdf', { type: 'application/pdf' }), 'pw');
    const reloaded = await PDFDocument.load(new Uint8Array(await unlocked.arrayBuffer()));
    const stream = reloaded.catalog.lookup(PDFName.of('TestStream'));
    expect(stream.dict.lookup(PDFName.of('Foo')).decodeText()).toBe('hello');
  });

  it('leaves a signature dictionary /Contents unencrypted', async () => {
    const { bytes } = await protectedWith((doc) => {
      const ref = doc.context.register(doc.context.obj({ Type: 'Sig', Contents: PDFHexString.of('00aabbcc') }));
      doc.catalog.set(PDFName.of('TestSig'), ref);
    });
    expect(bytes.toLowerCase()).toContain('<00aabbcc>');
  });

  // DEBT-34: Vitest runs on Node, where `Buffer` exists, so a library patch that calls it passes every
  // test here and throws `ReferenceError: Buffer is not defined` in a browser (Unlock, reported
  // 2026-10-02). A document keeps a `PDFInvalidObject` for any object pdf-lib could not parse, and the
  // stream writer inspects those on a full save. These tests take `Buffer` away for exactly that save.
  async function withoutBuffer(run) {
    const saved = globalThis.Buffer;
    delete globalThis.Buffer;
    try {
      return await run();
    } finally {
      globalThis.Buffer = saved;
    }
  }

  function unparseableObject(doc) {
    doc.context.assign(doc.context.nextRef(), PDFInvalidObject.of(new TextEncoder().encode('<< /Foo [ ) >>')));
  }

  it.each([
    ['with object streams', true],
    ['without object streams', false],
  ])('unlocks a file holding an object pdf-lib cannot parse, where there is no Buffer (%s)', async (_label, useObjectStreams) => {
    const doc = await PDFDocument.create();
    doc.addPage();
    unparseableObject(doc);
    doc.encrypt({ userPassword: 'pw', ownerPassword: 'pw' });
    const file = new File([await doc.save({ useObjectStreams })], 'bad-object.pdf', { type: 'application/pdf' });

    const unlocked = await withoutBuffer(() => unlockPdf(file, 'pw'));

    expect((await readWithPdfjs(new Uint8Array(await unlocked.arrayBuffer()))).pages).toHaveLength(1);
    expect(await probe(new File([unlocked], 'u.pdf'))).toBe('open');
  });

  it('protects a file holding an object pdf-lib cannot parse, where there is no Buffer', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    unparseableObject(doc);
    const file = new File([await doc.save()], 'bad-object.pdf', { type: 'application/pdf' });

    const protectedBlob = await withoutBuffer(() => protectPdf(file, 'pw'));

    expect(await probe(new File([protectedBlob], 'p.pdf'))).toBe('needs-password');
  });
  // DEBT-55: production sends PDFs whose latest revision lost the catalog's /Pages. pdf.js shows them (or asks for the
  // password), so Unlock and Protect open one; pdf-lib's save counts the pages and threw.
  describe('a PDF whose latest revision lost its page list', () => {
    it('unlocks one: pdf.js asks for the password, and the unlocked copy has every page', async () => {
      const encrypted = new Uint8Array(await (await createEncryptedPdfBlob('pw', { useObjectStreams: false })).arrayBuffer());
      const file = new File([withLaterRevisionLostPages(encrypted)], 'lost.pdf', { type: 'application/pdf' });
      expect(await probe(file)).toBe('needs-password');
      const unlocked = await unlockPdf(file, 'pw');
      const { pages } = await readWithPdfjs(await unlocked.arrayBuffer());
      expect(pages).toHaveLength(1);
      expect(await probe(new File([unlocked], 'u.pdf'))).toBe('open');
    });

    it('says Protect failed, not that the file may be encrypted, when the page list cannot be rebuilt', async () => {
      const file = new File([noRoot()], 'lost.pdf', { type: 'application/pdf' });
      const error = await protectPdf(file, 'pw').catch((err) => err);
      expect(error).toBeInstanceOf(ProtectFailed);
      expect(error.message).toBe('Failed to protect the PDF.');
      expect(error.cause).toBeInstanceOf(Error);
    });

    it('protects one, with every page', async () => {
      const file = new File([laterRevisionLostPages()], 'lost.pdf', { type: 'application/pdf' });
      const protectedBlob = await protectPdf(file, 'pw');
      expect(await probe(new File([protectedBlob], 'p.pdf'))).toBe('needs-password');
      expect((await readWithPdfjs(await protectedBlob.arrayBuffer(), 'pw')).pages).toEqual(['Page 1', 'Page 2', 'Page 3']);
    });
  });
});
