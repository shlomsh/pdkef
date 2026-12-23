import { describe, expect, it } from 'vitest';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import type { PageGlyph } from '../pageGlyphs.ts';
import { deletedPlaces, phrasePlaces } from './deletedPlaces.ts';
import type { SearchablePage } from './findMatches.ts';
import { buildPageText } from './pageText.ts';

const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });

interface Line { str: string; x?: number; y?: number; kind?: string; unread?: true }
interface Piece { id: string; pageIndex: number; kind: string; preview?: string; start: number; end: number; bbox: { x: number; y: number; width: number; height: number }; rect: { left: number; top: number; width: number; height: number } }

/** Pages whose every line is one piece of the file: 12-point letters, 6 points apart. */
function file(...pages: Line[][]) {
  const pieces: Piece[] = [];
  const searchable = pages.map((lines, pageIndex): SearchablePage => {
    const glyphs: PageGlyph[] = [];
    const items = lines.map(({ str, x = 100, y = 700, kind = 'text', unread }, row) => {
      [...str].forEach((ch, i) => glyphs.push({ unicode: ch, isSpace: ch === ' ', matrix: [12, 0, 0, 12, x + i * 6, y], width: 0.5 }));
      pieces.push({
        id: `${pageIndex}-${row}`, pageIndex, kind, ...(unread ? {} : { preview: str }), start: row, end: row + 1,
        bbox: { x, y: y - 4, width: str.length * 6, height: 14 },
        rect: { left: (x / 600) * 100, top: ((800 - y - 10) / 800) * 100, width: ((str.length * 6) / 600) * 100, height: (14 / 800) * 100 },
      });
      return { str, transform: [12, 0, 0, 12, x, y], width: str.length * 6, height: 12 };
    });
    return { text: buildPageText(pageIndex, items), geometry, glyphs };
  });
  const elsewhere = (...ids: string[]) => {
    const marks = pieces.filter(({ id }) => ids.includes(id)).map(({ rect, pageIndex, kind, preview }) => ({ pageIndex, kind, preview, ...rect }));
    const said = phrasePlaces(marks, searchable);
    const found = said && deletedPlaces(said, searchable, pieces);
    return found && {
      own: found.ownId,
      goes: Object.fromEntries(found.places.map(({ id }) => [id, found.pieces.get(id)!.map((piece) => piece.id)])),
      whole: [...found.alone],
      previews: found.places.flatMap(({ id }) => found.pieces.get(id)!.map((piece) => piece.preview)),
    };
  };
  return { elsewhere };
}

const NAME = { str: 'Dana Example' };

describe('deletedPlaces', () => {
  it('finds the same phrase as a piece of its own, and inside a longer line', () => {
    const { elsewhere } = file([NAME], [{ str: 'Seen by Dana Example today' }], [{ str: 'dana  example', y: 300 }]);
    expect(elsewhere('0-0')).toMatchObject({ own: '0:0-12', goes: { '0:0-12': ['0-0'], '1:8-20': ['1-0'], '2:0-13': ['2-0'] }, whole: ['0:0-12', '2:0-13'] });
  });

  it('looks for the phrase as it was, label and all', () => {
    const labelled = { str: 'Patient: Dana Example' };
    expect(file([labelled], [NAME]).elsewhere('0-0')).toBeNull();
    expect(file([labelled], [labelled]).elsewhere('0-0')?.whole).toEqual(['0:0-21', '1:0-21']);
  });

  it('finds a name whatever stands beside it, and still knows a piece that is the name alone', () => {
    const comma = { str: 'Dana Example,' };
    const { elsewhere } = file([comma], [comma], [NAME], [{ str: 'Seen by Dana Example.' }]);
    expect(elsewhere('0-0')).toMatchObject({ own: '0:0-12', goes: { '1:0-12': ['1-0'], '2:0-12': ['2-0'], '3:8-20': ['3-0'] }, whole: ['0:0-12', '1:0-12', '2:0-12'] });
  });

  it('never stops inside another word or number', () => {
    expect(file([{ str: 'Holiday' }], [{ str: 'Holidays in May' }]).elsewhere('0-0')).toBeNull();
    expect(file([{ str: '12345' }], [{ str: 'Account 9912345' }]).elsewhere('0-0')).toBeNull();
    expect(file([{ str: 'Holiday' }], [{ str: '(Holiday)' }]).elsewhere('0-0')?.goes['1:1-8']).toEqual(['1-0']);
  });

  it('says nothing for a phrase under four letters, an image, or a phrase that is nowhere else', () => {
    expect(file([{ str: 'May' }], [{ str: 'May' }]).elsewhere('0-0')).toBeNull();
    expect(file([{ ...NAME, kind: 'image' }], [NAME]).elsewhere('0-0')).toBeNull();
    expect(file([NAME], [{ str: 'Nobody' }]).elsewhere('0-0')).toBeNull();
  });

  it('leaves out a place the file has no piece for, which cannot be deleted', () => {
    expect(file([NAME], [{ ...NAME, kind: 'image' }], [NAME]).elsewhere('0-0')?.goes).toEqual({ '0:0-12': ['0-0'], '2:0-12': ['2-0'] });
  });

  it('reads pieces that were deleted together as one phrase, and takes every piece of it elsewhere', () => {
    const split = [{ str: 'Dana' }, { str: 'Example', x: 130 }];
    expect(file(split, [{ str: 'Nothing' }], split).elsewhere('0-0', '0-1')).toMatchObject({
      own: '0:0-12', goes: { '0:0-12': ['0-0', '0-1'], '2:0-12': ['2-0', '2-1'] }, whole: ['0:0-12', '2:0-12'],
    });
  });

  it('reads pointed Hebrew as whole words too', () => {
    const word = { str: 'אבגד' };
    for (const longer of ['אבגדְה', 'הַאבגד']) expect(file([word], [{ str: longer }]).elsewhere('0-0')).toBeNull();
    expect(file([word], [{ str: 'אבגדְ לבן' }]).elsewhere('0-0')?.goes).toMatchObject({ '1:0-5': ['1-0'] });
  });

  it('reads the words of a piece the Delete tool has not read yet', () => {
    const found = file([NAME], [{ ...NAME, unread: true }], [{ str: 'Seen by Dana Example', unread: true }]).elsewhere('0-0');
    expect(found?.whole).toEqual(['0:0-12', '1:0-12']);
    expect(found?.previews).toEqual(['Dana Example', 'Dana Example', 'Seen by Dana Example']);
  });

  it('does not take the line above or below along', () => {
    const { elsewhere } = file([NAME], [{ str: 'Room 4 upstairs', y: 712 }, NAME, { str: 'Room 5 upstairs', y: 688 }]);
    expect(elsewhere('0-0')?.goes).toMatchObject({ '1:16-28': ['1-1'] });
  });
});
