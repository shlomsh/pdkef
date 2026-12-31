// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { PDFDocument, PDFString } from '@cantoo/pdf-lib';
import { readRecentFiles, saveDraft } from '#lib/drafts/draftStore.ts';
import { importStandardAnnotations } from '#editor/comments/importAnnotations.ts';
import { forgetTabEntry } from '#lib/drafts/draftRemovalWatch.ts';
import { findKeptCopies, removeKeptCopies } from './removeOpenFile.ts';

const record = (name: string) => ({ fileName: `${name}.pdf`, fileType: 'application/pdf', fileBytes: new TextEncoder().encode(`%PDF-1.4 ${name}`).buffer, elements: [] });

const clear = async ({ fileBytes, fileName }: { fileBytes: ArrayBuffer; fileName: string }) => removeKeptCopies(await findKeptCopies(fileBytes, fileName));
const names = () => readRecentFiles().map((entry) => entry.fileName);

/** A PDF with a comment in it, as picked, and as Sign and Highlight keep it. */
async function commented() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 100]);
  page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [10, 10, 30, 30], Contents: PDFString.of('hi') })));
  const saved = await doc.save();
  const picked = { ...record('contract'), fileBytes: saved.slice().buffer as ArrayBuffer };
  return { picked, bare: { ...picked, fileBytes: (await importStandardAnnotations(picked.fileBytes)).bytes } };
}

describe('clearing the file this tab has open', () => {
  beforeEach(() => {
    localStorage.clear();
    indexedDB = new IDBFactory();
    forgetTabEntry();
  });

  it('takes it out with the work of every tool, and the reload cannot write it back', async () => {
    await saveDraft('sign', record('mine'));
    await saveDraft('redact', record('mine'));
    await saveDraft('redact', record('other'));
    expect(await clear(record('mine'))).toBe(true);
    expect(readRecentFiles().map((entry) => entry.fileName)).toEqual(['other.pdf']);
    expect(await saveDraft('redact', record('mine'))).toBe(false);
  });

  it('keeps saving it when the store could not remove it', async () => {
    await saveDraft('redact', record('stuck'));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: fake-indexeddb cannot fail a delete
    const broken = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(() => { throw new Error('no'); });
    expect(await clear(record('stuck'))).toBe(false);
    broken.mockRestore();
    expect(await saveDraft('redact', record('stuck'))).toBe(true);
  });

  it.each(['picked', 'bare'] as const)('finds the copy Sign or Highlight keeps without its comments, when the %s one is open', async (open) => {
    const files = await commented();
    await saveDraft('sign', files.bare);
    await saveDraft('redact', files.picked);
    // Another file under the same name is not a copy.
    await saveDraft('redact', { ...(await commented()).bare, fileBytes: await (async () => { const d = await PDFDocument.create(); d.addPage([50, 50]); return (await d.save()).slice().buffer as ArrayBuffer; })() });
    expect(names()).toEqual(['contract.pdf', 'contract.pdf', 'contract.pdf']);
    expect(await clear(files[open])).toBe(true);
    expect(names()).toEqual(['contract.pdf']);
    expect(await saveDraft('sign', files.bare)).toBe(false);
  });

  it('says so when a saved Merge holds it, and leaves a Merge without it alone', async () => {
    const merge = (...parts: string[]) => saveDraft('merge', { fileName: `${parts.join('+')}.pdf`, fileType: 'application/pdf', fileCount: parts.length, files: parts.map(record) } as never);
    await merge('mine', 'other');
    await merge('other', 'third');
    await saveDraft('redact', record('mine'));
    const found = await findKeptCopies(record('mine').fileBytes, 'mine.pdf');
    expect(found.inList).toBe(true);
    expect(await removeKeptCopies(found)).toBe(true);
    expect(names()).toEqual(['other+third.pdf']);
  });
});
