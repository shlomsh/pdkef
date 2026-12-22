// The rule on its own; what a whole Delete leaves in a file is deleteSharedLists.test.js.
import { describe, expect, it } from 'vitest';
import { PDFDict, PDFDocument, PDFName, type PDFRef } from '@cantoo/pdf-lib';
import { dropUndrawn, type Replaced } from './drawnParts.ts';

const N = PDFName.of;
const replaced = (...refs: PDFRef[]): Replaced => new Map(refs.map((ref) => [ref.tag, new Map()]));

/** One page drawing `/Used`, listing `/Used` and `/Old`. */
async function onePage() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const { context } = doc;
  const form = (): PDFRef => context.register(context.flateStream('', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 9, 9] }));
  const used = form();
  const old = form();
  const page = doc.addPage([9, 9]);
  page.node.set(N('Contents'), context.register(context.flateStream('/Used Do')));
  page.node.set(N('Resources'), context.obj({ XObject: { Used: used, Old: old } }));
  const listed = () => page.node.Resources()!.lookup(N('XObject'), PDFDict).keys().map((key) => key.decodeText());
  return { doc, used, old, listed };
}

describe('dropUndrawn', () => {
  it('drops a replaced part that is only listed, and its name', async () => {
    const { doc, used, old, listed } = await onePage();
    expect(dropUndrawn(doc, replaced(used, old))).toBe(true);
    expect(doc.context.lookup(old)).toBeUndefined();
    expect(doc.context.lookup(used)).toBeDefined();
    expect(listed()).toEqual(['Used']);
  });

  it('leaves a listed part the edits did not replace', async () => {
    const { doc, used, old, listed } = await onePage();
    expect(dropUndrawn(doc, replaced(used))).toBe(false);
    expect(doc.context.lookup(old)).toBeDefined();
    expect(listed()).toEqual(['Used', 'Old']);
  });
});
