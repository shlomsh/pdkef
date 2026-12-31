import { describe, expect, it } from 'vitest';
import { createPictureStore, marksKey, sameMarks, type PagePicture } from './pictureStore.ts';

const file = new ArrayBuffer(8);
const picture = (bytes = 100): PagePicture => ({ jpeg: new Uint8Array(bytes), width: 595, height: 842 });
const box = { id: 'a', type: 'blur', pageIndex: 0, left: 10, top: 10, width: 20, height: 5, strength: 0.3 };

function kept(limit = 1000) {
  const store = createPictureStore(limit);
  store.open(file, [0, 1, 2]);
  return store;
}

describe('the pictures kept between saves (PDK-301)', () => {
  it('gives back the picture of a page whose marks are the same', () => {
    const store = kept();
    const made = picture();
    store.keep(file, 0, [box], made);
    expect(store.take(0, marksKey([{ ...box }]))?.picture).toBe(made);
    expect(store.take(1, marksKey([box]))).toBeUndefined();
  });

  it.each([
    ['moved', { left: 10.001 }], ['resized', { height: 6 }], ['stronger', { strength: 0.31 }], ['another kind', { type: 'blackout' }],
    ['another colour', { color: '#fff' }], ['a property nobody thought of', { someday: 1 }],
  ])('never gives it back for a mark that is %s', (_, change) => {
    const store = kept();
    store.keep(file, 0, [box], picture());
    expect(store.take(0, marksKey([{ ...box, ...change }]))).toBeUndefined();
  });

  it('never gives it back when a mark was added, taken away or put in another order', () => {
    const store = kept();
    const other = { ...box, id: 'b', left: 50 };
    store.keep(file, 0, [box, other], picture());
    for (const marks of [[box], [other, box], [box, other, { ...box, id: 'c' }], []]) expect(store.take(0, marksKey(marks))).toBeUndefined();
  });

  it('takes no notice of what ties a mark to others, which draws nothing', () => {
    expect(marksKey([{ ...box, id: 'z', repeatGroupId: 'g', findSetId: 'f' }])).toBe(marksKey([box]));
  });

  it('knows a whiteout by the colour the save read for it', () => {
    const unread = { ...box, type: 'whiteout', colorMode: 'auto', color: undefined };
    expect(marksKey([unread], new Map([['a', '#fafafa']]))).toBe(marksKey([{ ...unread, color: '#fafafa' }]));
    expect(marksKey([unread])).not.toBe(marksKey([{ ...unread, color: '#fafafa' }]));
  });

  it('keeps nothing of another file, even one with the same bytes in it', () => {
    const store = kept();
    store.keep(file, 0, [box], picture());
    store.open(new ArrayBuffer(8), [0]);
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });

  it('takes nothing from a save that began with the file before', () => {
    const store = kept();
    const next = new ArrayBuffer(8);
    store.open(next, [0]);
    store.keep(file, 0, [box], picture());
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });

  it('lets go of a page that has no marks any more', () => {
    const store = kept();
    store.keep(file, 0, [box], picture());
    store.open(file, [1]);
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });

  it('stays within its limit, keeping what it has rather than making room', () => {
    const store = kept(250);
    for (const page of [0, 1, 2]) store.keep(file, page, [box], picture());
    expect([0, 1, 2].map((page) => store.take(page, marksKey([box])) !== undefined)).toEqual([true, true, false]);
  });

  it('counts a page drawn again once', () => {
    const store = kept(250);
    for (let i = 0; i < 5; i += 1) store.keep(file, 0, [{ ...box, left: i }], picture());
    store.keep(file, 1, [box], picture());
    expect(store.take(1, marksKey([box]))).toBeDefined();
  });

  it('says which marks still need drawing', () => {
    const store = kept();
    const [same, moved] = [box, { ...box, id: 'b', pageIndex: 1 }];
    store.keep(file, 0, [same], picture());
    store.keep(file, 1, [moved], picture());
    expect(store.missing(file, [same, { ...moved, left: 1 }])).toEqual([{ ...moved, left: 1 }]);
    expect(store.missing(new ArrayBuffer(8), [same])).toEqual([same]);
  });

  it('holds nothing once closed, even for a save of its file still on its way', () => {
    const store = kept();
    store.close();
    store.open(file, [0]);
    store.keep(file, 0, [box], picture());
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });

  it('keeps a copy of the marks a picture was drawn from, with the colours the save read', () => {
    const store = kept();
    const mark = { ...box, type: 'whiteout', points: [[1, 2]], color: undefined as string | undefined };
    store.keep(file, 0, [mark], picture(), { colours: new Map([['a', '#fafafa']]) });
    const key = marksKey([mark], new Map([['a', '#fafafa']]));
    mark.points[0][0] = 9;
    expect(store.take(0, key)?.drawnFrom).toEqual([{ ...mark, points: [[1, 2]], color: '#fafafa' }]);
  });

  it('lets go of one page, or of every one drawn ahead of a save', () => {
    const store = kept();
    store.keep(file, 0, [box], picture());
    store.keep(file, 1, [box], picture(), { ahead: true });
    store.keep(file, 2, [box], picture());
    store.drop('ahead');
    store.drop(2);
    expect([0, 1, 2].map((page) => store.take(page, marksKey([box])) !== undefined)).toEqual([true, false, false]);
  });

  it('says how much its pictures take', () => {
    const said: number[] = [];
    const store = createPictureStore(250, (bytes) => said.push(bytes));
    store.open(file, [0, 1, 2]);
    for (const page of [0, 1, 2]) store.keep(file, page, [box], picture());
    expect(said).toEqual([100, 200]);
  });

  it('is empty once cleared, and takes nothing until a save opens it again', () => {
    const store = kept();
    store.keep(file, 0, [box], picture());
    store.clear();
    store.keep(file, 0, [box], picture());
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });
});

describe('the look at the marks themselves, just before a kept picture is used (PDK-301)', () => {
  const stroke = { ...box, id: 'b', type: 'blurStroke', points: [[1, 2], [3, 4]] };

  it('passes the same marks, whatever ties them to others', () => {
    expect(sameMarks([box, stroke], [{ ...box, id: 'z', repeatGroupId: 'g' }, structuredClone(stroke)])).toBe(true);
    expect(sameMarks([{ ...box, color: undefined }], [box])).toBe(true);
  });

  it.each<[string, object[]]>([
    ['a Blur added', [box, stroke, { ...box, id: 'c' }]], ['one undone', [box]], ['one moved', [{ ...box, left: 10.001 }, stroke]], ['one resized', [{ ...box, height: 6 }, stroke]],
    ['one made stronger', [{ ...box, strength: 0.31 }, stroke]], ['a stroke that went on', [box, { ...stroke, points: [...stroke.points, [5, 6]] }]],
    ['a stroke with one point elsewhere', [box, { ...stroke, points: [[1, 2], [3, 5]] }]], ['another order', [stroke, box]], ['a property nobody thought of', [{ ...box, someday: 1 }, stroke]],
  ])('stops %s', (_, now) => {
    expect(sameMarks([box, stroke], now)).toBe(false);
  });
});
