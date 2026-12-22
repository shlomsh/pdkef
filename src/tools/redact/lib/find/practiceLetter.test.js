/**
 * PDK-189: the letter the home page opens in Redact, read the way Find reads it. One search has to
 * reach every place the name appears, and each kind of detail only the ones that are really there.
 */
import fs from 'fs';
import path from 'path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pointAtLegacyWorker } from '../../../../test/support/realPdfjs.ts';
import { pageGeometryFromPdfJsPage } from '#editor/geometry/coords.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { readTextItems } from '#lib/pdf/pdfTextItems.ts';
import { readGlyphs } from '../readGlyphs.js';
import { coveredTerms } from '../check/coveredTerms.ts';
import { findMatches } from './findMatches.ts';
import { PRESET_FINDERS, termFinder } from './finders.ts';
import { buildPageText } from './pageText.ts';

const LETTER = path.resolve(__dirname, '../../../../../public/images/redaction-guide/practice-letter.pdf');

describe('Find on the practice letter', () => {
  let page;
  beforeAll(async () => {
    pointAtLegacyWorker(pdfjs);
    const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(LETTER)), wasmUrl: PDFJS_WASM_URL }).promise;
    const first = await doc.getPage(1);
    const items = (await readTextItems(first)).filter((item) => typeof item.str === 'string');
    page = { text: buildPageText(0, items), geometry: pageGeometryFromPdfJsPage(first), glyphs: await readGlyphs(pdfjs, first) };
  });
  const found = (finder) => findMatches([page], finder).map((match) => match.text);

  it('finds the name in all three places, boxed on the name alone', () => {
    const matches = findMatches([page], termFinder('poppy marlowe'));
    expect(matches.map((match) => match.text)).toEqual(['Poppy Marlowe', 'Poppy Marlowe', 'Poppy Marlowe']);
    const terms = coveredTerms([{ glyphs: page.glyphs, geometry: page.geometry, boxes: matches.flatMap((match) => match.boxes) }]);
    expect(terms.map((term) => term.label)).toEqual(['Poppy Marlowe']);
  });

  it('finds one phone number and one email address, and reads no pay or account number as a phone number', () => {
    expect(found(PRESET_FINDERS.phone)).toEqual(['(202) 555-0142']);
    expect(found(PRESET_FINDERS.email)).toEqual(['sourdough.fan@example.com']);
  });

  it('finds both ID numbers and the account number', () => {
    expect(found(PRESET_FINDERS.idNumber)).toEqual(['000-12-3456', '000-12-3456', '1234567890']);
  });
});
