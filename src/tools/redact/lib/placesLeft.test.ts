import { describe, expect, it } from 'vitest';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import type { SearchablePage } from './find/findMatches.ts';
import { buildPageText } from './find/pageText.ts';
import type { PageGlyph } from './pageGlyphs.ts';
import { placeLookup, placesLeft } from './placesLeft.ts';
import type { RedactElement } from './redactElements.ts';

const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });

interface Line { str: string; y?: number }
/** 12-point letters, 6 points apart, from 100 points in. */
function page(pageIndex: number, ...lines: Line[]): SearchablePage {
  const glyphs: PageGlyph[] = lines.flatMap(({ str, y = 700 }) => [...str].map((ch, i) => (
    { unicode: ch, isSpace: ch === ' ', matrix: [12, 0, 0, 12, 100 + i * 6, y], width: 0.5 } as PageGlyph
  )));
  const items = lines.map(({ str, y = 700 }) => ({ str, transform: [12, 0, 0, 12, 100, y], width: str.length * 6, height: 12 }));
  return { text: buildPageText(pageIndex, items), geometry, glyphs };
}

/** Around `letters` letters of the line on the baseline `y`. */
const rect = (letters: number, y = 700) => ({ left: (97 / 600) * 100, top: ((800 - y - 12) / 800) * 100, width: ((letters * 6 + 6) / 600) * 100, height: (18 / 800) * 100 });
const box = (id: string, pageIndex: number, letters: number, y?: number) => ({ id, type: 'blackout', color: '#000000', pageIndex, ...rect(letters, y) }) as RedactElement;
const piece = (id: string, pageIndex: number, preview: string, y?: number) => ({ id, pageIndex, kind: 'text', preview, rect: rect(preview.length, y) });
const deletion = ({ id, pageIndex, kind, preview, rect: at }: ReturnType<typeof piece>) => ({ id: `deletion-${id}`, sourceObjectId: id, type: 'delete', pageIndex, kind, preview, ...at }) as unknown as RedactElement;

const NAME = 'Dana Example';
const pages = [
  page(0, { str: NAME }, { str: 'Room 4', y: 600 }),
  page(1, { str: `Seen by ${NAME}` }),
  page(2, { str: 'Nothing here' }),
  page(3, { str: NAME }, { str: 'Room 4', y: 600 }),
];
const look = (elements: RedactElement[], more: Partial<Parameters<typeof placesLeft>[0]> = {}) => all(elements, more).left;
const all = (elements: RedactElement[], more: Partial<Parameters<typeof placesLeft>[0]> = {}) => placesLeft({
  elements, past: [], pages, skipped: [], pieces: [], lookup: placeLookup(more.pages ?? pages), deletedIds: new Set(elements.flatMap((el) => ('sourceObjectId' in el ? [String(el.sourceObjectId)] : []))), ...more,
});
/** A brush stroke round the same letters. */
const stroke = (id: string, pageIndex: number, letters: number, y?: number) => ({ id, type: 'blurStroke', points: [], sizePt: 12, pageIndex, ...rect(letters, y) }) as unknown as RedactElement;
const ids = (left: ReturnType<typeof look>) => left.map(({ place }) => place.id);

describe('placesLeft: what nobody has decided on, over everything covered or deleted', () => {
  it('is nothing before anything is covered', () => {
    expect(look([])).toEqual([]);
  });

  it('forgives a brush stroke whose round end reached the word next to the name, and takes a box as it was drawn', () => {
    const numbered = [page(0, { str: `${NAME} 1` }), page(1, { str: `${NAME} 2` })];
    const past = stroke('a', 0, 14);
    // The middle of the brush went from the first letter to the last one of the name.
    const painted = { ...past, points: [[103 / 6, 13], [166 / 6, 13]] } as unknown as RedactElement;
    expect(ids(look([painted], { pages: numbered }))).toEqual(['1:0-12']);
    expect(look([box('b', 0, 14)], { pages: numbered })).toEqual([]);
    // Where all of it is somewhere else too, all of it is what was meant.
    expect(ids(look([painted], { pages: [...numbered, page(2, { str: `${NAME} 1` })] }))).toEqual(['2:0-14']);
  });

  it('is every other place of a covered name, with the box it was asked at', () => {
    const found = look([box('a', 0, 12)]);
    expect(ids(found)).toEqual(['1:8-20', '3:0-12']);
    expect(found.map(({ markId }) => markId)).toEqual(['a', 'a']);
  });

  it('leaves out what is covered and what was skipped', () => {
    expect(ids(look([box('a', 0, 12), box('b', 3, 12)]))).toEqual(['1:8-20']);
    expect(ids(look([box('a', 0, 12)], { skipped: ['3:0-12'] }))).toEqual(['1:8-20']);
    expect(ids(look([box('a', 0, 12), box('b', 3, 12)], { skipped: ['1:8-20'] }))).toEqual([]);
  });

  it('a brush stroke covers words as a box does: its other places are left, and it covers one', () => {
    expect(look([stroke('s', 0, 12)]).map(({ markId, place }) => [markId, place.id])).toEqual([['s', '1:8-20'], ['s', '3:0-12']]);
    expect(ids(look([box('a', 0, 12), stroke('s', 3, 12)]))).toEqual(['1:8-20']);
  });

  it('names the places of a deleted phrase that nothing can be deleted at, which no note can go to', () => {
    const [own, second] = [piece('p0', 0, NAME), piece('p3', 3, NAME)];
    const deleted = [deletion(own)];
    const some = all(deleted, { pieces: [own, second] });
    expect([ids(some.left), some.uncounted]).toEqual([['3:0-12'], ['1:8-20']]);
    // The file's pieces are not read yet: nothing is counted, and nothing is lost sight of.
    const none = all(deleted, { pieces: [] });
    expect([ids(none.left), none.uncounted]).toEqual([[], ['1:8-20', '3:0-12']]);
    expect(all([...deleted, box('b', 1, 20)], { pieces: [own, second] }).uncounted).toEqual([]);
  });

  it('adds up several names, in page order, and counts no place twice', () => {
    expect(ids(look([box('b', 0, 6, 600), box('a', 0, 12)]))).toEqual(['1:8-20', '3:0-12', '3:13-19']);
    // "Dana" at the end of the first page as well: its places are inside the whole name's.
    const more = [...pages, page(4, { str: 'Dana' })];
    expect(ids(look([box('a', 0, 12), box('d', 4, 4)], { pages: more }))).toEqual(['1:8-20', '3:0-12']);
  });

  it('takes a box drawn over most of the words as the answer there, and one over a part of them as not', () => {
    expect(ids(look([box('a', 0, 12), box('b', 3, 10)]))).toEqual(['1:8-20']);
    // Only "Dana" is under it: "Example" can still be read.
    expect(ids(look([box('a', 0, 12), box('b', 3, 4)]))).toEqual(['1:8-20', '3:0-12']);
  });

  it('a shorter phrase skipped at the same spot says nothing about the longer one', () => {
    expect(ids(look([box('a', 0, 12)], { skipped: ['3:0-4'] }))).toEqual(['1:8-20', '3:0-12']);
  });

  it('an edit reads only the box it changed', () => {
    const reads: number[] = [];
    const watched = pages.map((it) => ({ ...it, get glyphs() { reads.push(it.text.pageIndex); return it.glyphs; } }));
    const lookup = placeLookup(watched);
    const [first, second] = [box('a', 0, 12), box('c', 1, 12)];
    look([first], { pages: watched, lookup });
    reads.length = 0;
    look([first], { pages: watched, lookup });
    expect(reads).toEqual([]);
    look([first, second], { pages: watched, lookup });
    expect(reads.length).toBeGreaterThan(0);
  });

  describe('after a deletion', () => {
    const file = [piece('p0', 0, NAME), piece('p1', 1, `Seen by ${NAME}`), piece('p3', 3, NAME)];

    it('is where the same words can still be deleted', () => {
      const found = look([deletion(file[0]!)], { pieces: file });
      expect(ids(found)).toEqual(['1:8-20', '3:0-12']);
      expect(ids(look([deletion(file[0]!), deletion(file[2]!)], { pieces: file }))).toEqual(['1:8-20']);
    });

    it('takes a box over the words as an answer too, and a deletion under a box as one', () => {
      expect(ids(look([deletion(file[0]!), box('b', 3, 12)], { pieces: file }))).toEqual(['1:8-20']);
      expect(ids(look([box('a', 0, 12), deletion(file[2]!)], { pieces: file }))).toEqual(['1:8-20']);
    });

    it('is nothing where no piece of the file can go', () => {
      expect(look([deletion(file[0]!)], { pieces: [file[0]!] })).toEqual([]);
    });
  });
});
