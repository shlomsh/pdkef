import { describe, expect, it } from 'vitest';
import { rotateQuad, type Quad } from '#lib/pageEnhance/quad.ts';
import type { Pins } from './edges/follow.ts';
import { FULL_QUAD, turnedPins } from './quad.ts';
import type { ScanPage } from '../state/scanWork.ts';
import {
  afterRemoval, exportKeyFor, failedPositions, isCurrentKey, newPage, partitionFiles, replacePage, partitionTurned,
  markedAxis, markedSpine, pageFromDraft, patchPage, readingOrder, processArgs, restoredPages, resultKey, shownAspect, shownPhoto, tileDelta, turnKeyOf, turnPage, withInspection,
} from './scanPages.ts';

const photo = (name = 'a.jpg') => new File(['x'], name, { type: 'image/jpeg' });
const key = { altKey: false, metaKey: false, ctrlKey: false, shiftKey: false };

describe('markedAxis', () => {
  const page = (aspect: number, turns = 0, quad: Quad = FULL_QUAD) => ({ ...newPage(photo(), 'document'), aspect, turns, quad });
  it('runs the line down a landscape photo whose corners are the whole picture (an open book)', () => {
    expect(markedAxis(page(4 / 3))).toBe('x');
  });
  it('runs it across a portrait photo (two documents one above the other)', () => {
    expect(markedAxis(page(3 / 4))).toBe('y');
  });
  it('goes by the page as shown: a portrait photo turned once is landscape', () => {
    expect(markedAxis(page(3 / 4, 1))).toBe('x');
  });
  it('goes by the corners found on the photo, in pixels: a wide page found on a portrait photo', () => {
    const wide: Quad = [{ x: 0.05, y: 0.35 }, { x: 0.95, y: 0.35 }, { x: 0.95, y: 0.65 }, { x: 0.05, y: 0.65 }];
    expect(markedAxis(page(3 / 4, 0, wide))).toBe('x');
  });
});

describe('markedSpine', () => {
  const page = (aspect: number, quad: Quad = FULL_QUAD) => ({ ...newPage(photo(), 'document'), aspect, quad });
  it('starts the line in the middle of the paper, not of the picture, so an off-centre book starts with equal halves', () => {
    const offCentre: Quad = [{ x: 0.2, y: 0.1 }, { x: 0.6, y: 0.1 }, { x: 0.6, y: 0.9 }, { x: 0.2, y: 0.9 }];
    const spine = markedSpine(page(2, offCentre), 'x');
    expect(spine.top).toBeCloseTo(0.4, 6);
    expect(spine.bottom).toBeCloseTo(0.4, 6);
  });
  it('carries a slanted paper\'s middle out to the picture\'s edges', () => {
    const slanted: Quad = [{ x: 0.2, y: 0.25 }, { x: 0.6, y: 0.25 }, { x: 0.7, y: 0.75 }, { x: 0.3, y: 0.75 }];
    // Middle 0.4 at the paper's top (y 0.25), 0.5 at its bottom (y 0.75): x = 0.35 + 0.2y.
    const spine = markedSpine(page(2, slanted), 'x');
    expect(spine.top).toBeCloseTo(0.35, 6);
    expect(spine.bottom).toBeCloseTo(0.55, 6);
  });
  it('runs a line across through the middle of the paper\'s height', () => {
    const upper: Quad = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.5 }, { x: 0.1, y: 0.5 }];
    const spine = markedSpine(page(0.5, upper), 'y');
    expect(spine.top).toBeCloseTo(0.3, 6);
    expect(spine.bottom).toBeCloseTo(0.3, 6);
  });
  it('is the middle of the picture when the paper is the whole picture', () => {
    expect(markedSpine(page(2), 'x')).toEqual({ top: 0.5, bottom: 0.5 });
  });
});

describe('readingOrder', () => {
  it("keeps the top piece first on 'y', even when the lines would say right to left", () => {
    expect(readingOrder(['top', 'bottom'], 'y', null, { left: 1, right: 5 })).toEqual(['top', 'bottom']);
  });
  it('reads an unknown order from the lines: the right piece first when its lines are longer', () => {
    expect(readingOrder(['left', 'right'], 'x', null, { left: 1, right: 5 })).toEqual(['right', 'left']);
    expect(readingOrder(['left', 'right'], 'x', null, { left: 5, right: 1 })).toEqual(['left', 'right']);
  });
  it('trusts a known order over the lines', () => {
    expect(readingOrder(['left', 'right'], 'x', true, { left: 5, right: 1 })).toEqual(['right', 'left']);
    expect(readingOrder(['left', 'right'], 'x', false, { left: 1, right: 5 })).toEqual(['left', 'right']);
  });
});

describe('scanPages', () => {
  it('shows a turned page its turned preview, and waits for it', () => {
    const page = { ...newPage(photo(), 'document'), preview: 'blob:p', turns: 1 };
    expect(shownPhoto(page, {})).toBeNull();
    expect(shownPhoto(page, { [`${page.id}|1`]: 'blob:t' })).toBe('blob:t');
  });
  it('makes pages with fresh ids, the whole photo as corners and the look given', () => {
    const a = newPage(photo(), 'grayscale');
    const b = newPage(photo(), 'document');
    expect(b.id).toBe(a.id + 1);
    expect(a).toMatchObject({ filter: 'grayscale', quad: FULL_QUAD, turns: 0, guessed: false, edited: false, found: null, preview: null, pins: null });
    expect(a.fine).toBe(false);
  });

  it('keys a result differently once fine is on', () => {
    // Protects: toggling Fine-tune edges reprocesses the page.
    const page = newPage(photo(), 'document');
    expect(resultKey({ ...page, fine: true })).not.toBe(resultKey({ ...page, fine: false }));
  });

  it('keys a result by id, corners, look and turns, and knows when a key is still current', () => {
    const page = newPage(photo(), 'document');
    const k = resultKey(page);
    expect(k.startsWith(`${page.id}|`)).toBe(true);
    expect(isCurrentKey([page], k)).toBe(true);
    expect(isCurrentKey([turnPage([page], page.id)[0]], k)).toBe(false);
    expect(isCurrentKey([], k)).toBe(false);
  });

  it('keys a result by its pins too: other pins are another result, equal pins the same one', () => {
    const page = newPage(photo(), 'document');
    const pinned = (k: number) => ({ ...page, pins: [[{ k, at: { x: 0.5, y: 0.1 } }], [], [], []] as ScanPage['pins'] });
    expect(resultKey(pinned(0.5))).not.toBe(resultKey(page));
    expect(resultKey(pinned(0.5))).not.toBe(resultKey(pinned(0.6)));
    expect(resultKey(pinned(0.5))).toBe(resultKey(pinned(0.5)));
  });

  it('still reads the id and recognises a page with pins, the id being first in the key', () => {
    const page = { ...newPage(photo(), 'document'), pins: [[{ k: 0.5, at: { x: 0.5, y: 0.1 } }], [], [], []] as ScanPage['pins'] };
    const k = resultKey(page);
    expect(k.startsWith(`${page.id}|`)).toBe(true);
    expect(isCurrentKey([page], k)).toBe(true);
    expect(isCurrentKey([{ ...page, pins: null }], k)).toBe(false);
  });

  it('splits a pick into photos and the names of what is skipped', () => {
    const text = new File(['x'], 'notes.txt', { type: 'text/plain' });
    expect(partitionFiles([photo('a.jpg'), text], ['image/jpeg'])).toEqual({ accepted: [expect.any(File)], rejectedNames: ['notes.txt'] });
  });

  it('turns a page a quarter either way: left from upright is three quarters clockwise', () => {
    const page = newPage(photo(), 'document');
    expect(turnPage([page], page.id, -1)[0].turns).toBe(3);
    expect(turnPage([{ ...page, turns: 3 }], page.id, 1)[0].turns).toBe(0);
    expect(turnPage([page], page.id)[0].turns).toBe(1);
  });

  describe('withInspection', () => {
    const guess = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }] as typeof FULL_QUAD;
    it('adopts the guessed corners and the photo size', () => {
      const page = newPage(photo(), 'document');
      const [next] = withInspection([page], page.id, { quad: guess, width: 200, height: 100, turns: 0 }, 'blob:p', true);
      expect(next).toMatchObject({ guessed: true, found: true, quad: guess, preview: 'blob:p', aspect: 2 });
    });
    it('clears pins when the guess replaces the corners, and keeps them on corners the person set', () => {
      const pins = [[{ k: 0.5, at: { x: 0.5, y: 0.1 } }], [], [], []] as ScanPage['pins'];
      const page = { ...newPage(photo(), 'document'), pins };
      expect(withInspection([page], page.id, { quad: guess, width: 1, height: 1, turns: 0 }, null, true)[0].pins).toBeNull();
      const mine = { ...page, edited: true };
      expect(withInspection([mine], mine.id, { quad: guess, width: 1, height: 1, turns: 0 }, null, true)[0].pins).toBe(pins);
    });
    it('keeps corners the person moved', () => {
      const page = { ...newPage(photo(), 'document'), edited: true };
      expect(withInspection([page], page.id, { quad: guess, width: 1, height: 1, turns: 0 }, null, true)[0].quad).toBe(page.quad);
    });
    it('marks an unreadable photo guessed with no preview and no aspect', () => {
      const page = newPage(photo(), 'document');
      expect(withInspection([page], page.id, null, null, true)[0]).toMatchObject({ guessed: true, found: false, preview: null, aspect: null });
    });
    const sideways = { quad: guess, width: 2, height: 1, turns: 1 };
    it('gives a new page the turns found', () => {
      const page = newPage(photo(), 'document');
      expect(withInspection([page], page.id, sideways, null, true)[0].turns).toBe(1);
    });
    it('keeps a Rotate the person made before inspection finished', () => {
      const page = { ...newPage(photo(), 'document'), turns: 2 };
      expect(withInspection([page], page.id, sideways, null, true)[0].turns).toBe(2);
    });
    it('leaves the turns of a page whose corners the person set, since they were read from the guess', () => {
      const page = { ...newPage(photo(), 'document'), edited: true };
      expect(withInspection([page], page.id, sideways, null, true)[0].turns).toBe(0);
    });
    it('leaves a restored page at the turns its person left it at, even 0', () => {
      const page = newPage(photo(), 'document');
      expect(withInspection([page], page.id, sideways, null, false)[0].turns).toBe(0);
    });
    const asked = { spine: { top: 0.5, bottom: 0.52 }, rightToLeft: null, axis: 'x' } as const;
    it('asks the split question the inspection found on a fresh photo', () => {
      const page = newPage(photo(), 'document');
      expect(withInspection([page], page.id, { ...sideways, question: asked }, null, true)[0].question).toEqual(asked);
    });
    it('drops the question when the person turned the page before the inspection came back: its line was read in another frame', () => {
      const turned = { ...newPage(photo(), 'document'), turns: 1 };
      expect(withInspection([turned], turned.id, { ...sideways, turns: 3, question: asked }, null, true)[0].question).toBeNull();
      const still = { ...newPage(photo(), 'document'), turns: 3 };
      expect(withInspection([still], still.id, { ...sideways, turns: 3, question: asked }, null, true)[0].question).toEqual(asked);
    });
    it('never asks on an edited page (the halves of a split) or a restored one (it keeps its saved question)', () => {
      const edited = { ...newPage(photo(), 'document'), edited: true };
      expect(withInspection([edited], edited.id, { ...sideways, question: asked }, null, true)[0].question).toBeNull();
      const restored = { ...newPage(photo(), 'document'), question: { ...asked, rightToLeft: true } };
      expect(withInspection([restored], restored.id, { ...sideways, question: asked }, null, false)[0].question).toEqual(restored.question);
      const answered = newPage(photo(), 'document');
      expect(withInspection([answered], answered.id, { ...sideways, question: asked }, null, false)[0].question).toBeNull();
    });
    it('leaves other pages alone', () => {
      const [a, b] = [newPage(photo(), 'document'), newPage(photo(), 'document')];
      expect(withInspection([a, b], a.id, null, null, true)[1]).toBe(b);
    });
  });

  it('patches and turns one page only', () => {
    const [a, b] = [newPage(photo(), 'document'), newPage(photo(), 'document')];
    expect(patchPage([a, b], a.id, { edited: true }).map((p) => p.edited)).toEqual([true, false]);
    expect(turnPage([{ ...a, turns: 3 }, b], a.id).map((p) => p.turns)).toEqual([0, 0]);
    expect(turnPage([a, b], b.id).map((p) => p.turns)).toEqual([0, 1]);
  });

  it('reads arrows as moves, and nothing with a modifier', () => {
    expect(tileDelta({ ...key, key: 'ArrowLeft' })).toBe(-1);
    expect(tileDelta({ ...key, key: 'ArrowUp' })).toBe(-1);
    expect(tileDelta({ ...key, key: 'ArrowRight' })).toBe(1);
    expect(tileDelta({ ...key, key: 'ArrowDown' })).toBe(1);
    expect(tileDelta({ ...key, key: 'a' })).toBe(0);
    expect(tileDelta({ ...key, key: 'ArrowLeft', shiftKey: true })).toBe(0);
  });

  it('keys turned previews only for turned pages, and shows the photo as it should be seen', () => {
    const page = { ...newPage(photo(), 'document'), preview: 'blob:p', aspect: 2 };
    expect(turnKeyOf(page)).toBeNull();
    expect(turnKeyOf(undefined)).toBeNull();
    expect(shownPhoto(page, {})).toBe('blob:p');
    const turned = { ...page, turns: 1 };
    expect(turnKeyOf(turned)).toBe(`${page.id}|1`);
    expect(shownPhoto(turned, {})).toBeNull();
    expect(shownPhoto(turned, { [`${page.id}|1`]: 'blob:t' })).toBe('blob:t');
    expect(shownAspect(page)).toBe(2);
    expect(shownAspect(turned)).toBe(0.5);
    expect(shownAspect(undefined)).toBe(0.75);
  });

  it('splits the turned previews by a key test', () => {
    expect(partitionTurned({ '1|1': 'a', '2|1': 'b' }, (k) => k.startsWith('1|'))).toEqual({ kept: { '2|1': 'b' }, dropped: ['a'] });
  });

  it('counts failed pages from one, in list order', () => {
    const pages = [newPage(photo(), 'document'), newPage(photo(), 'document'), newPage(photo(), 'document')];
    expect(failedPositions(pages, [pages[2].id, pages[0].id])).toBe('1, 3');
  });

  describe('afterRemoval', () => {
    const pages = [newPage(photo(), 'document'), newPage(photo(), 'document'), newPage(photo(), 'document')];
    it('lands on the page that takes its place, or the one before at the end', () => {
      expect(afterRemoval(pages, pages[1].id).neighbour).toBe(pages[2]);
      expect(afterRemoval(pages, pages[2].id).neighbour).toBe(pages[1]);
    });
    it('finds nothing for an unknown id', () => {
      expect(afterRemoval(pages, -1).removed).toBeUndefined();
    });
  });

  describe('restoredPages', () => {
    const [a, b, c] = [newPage(photo(), 'document'), newPage(photo(), 'document'), newPage(photo(), 'document')];
    it('puts a page back at the index it left, among the others', () => {
      expect(restoredPages([a, c], b, 1)).toEqual([a, b, c]);
      expect(restoredPages([b, c], a, 0)).toEqual([a, b, c]);
    });
    it('puts it last when its place is past the end (the pages after it were removed too)', () => {
      expect(restoredPages([a], c, 5)).toEqual([a, c]);
    });
  });

  describe('replacePage', () => {
    it('puts the new page at the old index with a new id, keeping the look and resetting the turns', () => {
      const [a, b, c] = [newPage(photo(), 'document'), { ...newPage(photo(), 'grayscale'), turns: 2 }, newPage(photo(), 'document')];
      const fresh = newPage(photo(), 'document');
      const next = replacePage([a, b, c], b.id, fresh);
      expect(next.map((p) => p.id)).toEqual([a.id, fresh.id, c.id]);
      expect(next[1]).toMatchObject({ filter: 'grayscale', turns: 0 });
      expect(next[1].id).not.toBe(b.id);
    });
    it('leaves the pages alone for an unknown id', () => {
      const a = newPage(photo(), 'document');
      expect(replacePage([a], -1, newPage(photo(), 'document'))).toEqual([a]);
    });
  });

  describe('exportKeyFor', () => {
    const [a, b] = [{ ...newPage(photo(), 'document'), guessed: true }, newPage(photo(), 'document')];
    it('waits until every page has been inspected and none failed', () => {
      expect(exportKeyFor([], [], 'fit', 'none')).toBeNull();
      expect(exportKeyFor([a, b], [], 'fit', 'none')).toBeNull();
      expect(exportKeyFor([a], [a.id], 'fit', 'none')).toBeNull();
    });
    it('joins the result keys and the settings', () => {
      expect(exportKeyFor([a], [], 'a4', 'small')).toBe(`${resultKey(a)}|a4|small`);
    });
  });
});

describe('withInspection for corners that were found on a PDF sheet', () => {
  const found = [{ x: 0, y: 0 }, { x: 0.5, y: 0 }, { x: 0.5, y: 1 }, { x: 0, y: 1 }] as typeof FULL_QUAD;
  const guess = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }] as typeof FULL_QUAD;

  it('makes the preview and aspect but keeps the corners and turns', () => {
    const page = { ...newPage(photo(), 'document'), quad: found, guessed: true, found: true, edited: true };
    const [next] = withInspection([page], page.id, { quad: guess, width: 200, height: 100, turns: 1 }, 'blob:p', true);
    expect(next).toMatchObject({ quad: found, turns: 0, preview: 'blob:p', aspect: 2 });
  });
});

describe('a remembered page and what the warp is handed for it', () => {
  const QUAD: Quad = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }];
  const PINS: Pins = [[{ k: 7, at: { x: 0.5, y: 0.12 } }], [], [], []];
  const stored = { filter: 'original', turns: 0, quad: QUAD, pins: PINS, sheet: false, fine: false, opened: null, question: null } as const;

  it('processes a photo with fine off, so no traced border is used for the flattening', () => {
    expect(processArgs(newPage(photo(), 'document'))[5]).toBe(false);
  });

  it('hands the photo, its look and whether to read its paper edges', () => {
    const file = photo('p.jpg');
    const [handed, , filter, paperEdges] = processArgs(newPage(file, 'grayscale'));
    expect(handed).toBe(file);
    expect(filter).toBe('grayscale');
    expect(paperEdges).toBe(true);
    expect(processArgs({ ...newPage(file, 'grayscale'), sheet: true })[3]).toBe(false);
  });

  it('brings a page\'s pins back with its corners, and the warp is handed them', () => {
    const page = pageFromDraft(photo(), stored);
    expect(page).toMatchObject({ filter: 'original', quad: QUAD, pins: PINS, edited: true });
    const args = processArgs(page);
    expect(args[1]).toEqual(QUAD);
    expect(args[4]).toEqual(PINS);
  });

  it('brings back the corners a page opened with and the split question it was asking', () => {
    const opened: Quad = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }];
    const question = { spine: { top: 0.4, bottom: 0.6 }, rightToLeft: true, axis: 'x' as const };
    expect(pageFromDraft(photo(), { ...stored, opened, question }), 'opened and question').toMatchObject({ opened, question });
  });

  it('hands the warp the pins turned with the page, in the side order of its turned corners', () => {
    const args = processArgs(pageFromDraft(photo(), { ...stored, turns: 1 }));
    expect(args[1]).toEqual(rotateQuad(QUAD, 1));
    expect(args[4]).toEqual(turnedPins(PINS, 1));
  });

  it('keeps the whole photo as corners, and not the person\'s, for a page saved without corners', () => {
    const page = pageFromDraft(photo(), { ...stored, quad: null, pins: null, turns: 2, sheet: true, fine: true });
    expect(page).toMatchObject({ quad: FULL_QUAD, pins: null, edited: false, turns: 2, sheet: true, fine: true });
  });
});
