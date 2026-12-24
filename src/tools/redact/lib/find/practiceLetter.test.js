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
import { englishRedactMessages } from '../../messages.ts';
import { placesNoteView } from '../placesNote.ts';
import { PRESET_FINDERS, termFinder } from './finders.ts';
import { otherPlaces } from './otherPlaces.ts';
import { buildPageText } from './pageText.ts';

const LETTER = path.resolve(__dirname, '../../../../../public/images/redaction-guide/practice-letter.pdf');

describe('Find on the practice letter', () => {
  let pages;
  beforeAll(async () => {
    pointAtLegacyWorker(pdfjs);
    const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(LETTER)), wasmUrl: PDFJS_WASM_URL }).promise;
    pages = await Promise.all(Array.from({ length: doc.numPages }, async (_, pageIndex) => {
      const page = await doc.getPage(pageIndex + 1);
      const items = (await readTextItems(page)).filter((item) => typeof item.str === 'string');
      return { text: buildPageText(pageIndex, items), geometry: pageGeometryFromPdfJsPage(page), glyphs: await readGlyphs(pdfjs, page) };
    }));
  });
  const found = (finder) => findMatches(pages, finder).map((match) => match.text);

  it('finds the name in all four places, on both pages, boxed on the name alone', () => {
    const matches = findMatches(pages, termFinder('poppy marlowe'));
    expect(matches.map((match) => match.text)).toEqual(Array(4).fill('Poppy Marlowe'));
    expect(matches.map((match) => match.pageIndex)).toEqual([0, 0, 0, 1]);
    const terms = coveredTerms(pages.map(({ glyphs, geometry }, pageIndex) => (
      { glyphs, geometry, boxes: matches.filter((match) => match.pageIndex === pageIndex).flatMap((match) => match.boxes) })));
    expect(terms.map((term) => term.label)).toEqual(['Poppy Marlowe']);
  });

  it('finds the phone number on both pages and one email address, and reads no pay, date or account number as a phone number', () => {
    expect(found(PRESET_FINDERS.phone)).toEqual(['(202) 555-0142', '(202) 555-0142']);
    expect(found(PRESET_FINDERS.email)).toEqual(['sourdough.fan@example.com']);
  });

  it('finds both ID numbers and the account number', () => {
    expect(found(PRESET_FINDERS.idNumber)).toEqual(['000-12-3456', '000-12-3456', '1234567890']);
  });

  /** What the note says under a box over the words where they first appear. */
  const noteOver = (words) => {
    const [mark] = findMatches(pages, termFinder(words));
    const { places, ownId, everyPage } = otherPlaces({ pageIndex: mark.pageIndex, ...mark.boxes[0] }, pages);
    return placesNoteView({
      places, ownId, everyPage, coveredIds: new Set([ownId]), skippedIds: new Set(), canUndo: false, tool: 'Blackout',
      walk: { markId: 'mark', offering: true, currentId: null, checking: false, settled: false },
    }, englishRedactMessages).text;
  };

  it.each([
    ['the phone number', '(202) 555-0142', 'Also on page 2'],
    ['the home address', '7 Teacup Lane, Sampleton', 'Also on page 2'],
    ['the name', 'Poppy Marlowe', 'Also in 3 other places'],
  ])('PDK-227: a box over %s is told about the page nobody is looking at', (_, words, text) => {
    expect(noteOver(words)).toBe(text);
  });
});
