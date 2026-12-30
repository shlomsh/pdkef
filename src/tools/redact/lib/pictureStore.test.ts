import { describe, expect, it } from 'vitest';
import { createPictureStore, marksKey, type PagePicture } from './pictureStore.ts';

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
    store.keep(file, 0, marksKey([box]), made);
    expect(store.take(0, marksKey([{ ...box }]))).toBe(made);
    expect(store.take(1, marksKey([box]))).toBeUndefined();
  });

  it.each([
    ['moved', { left: 10.001 }], ['resized', { height: 6 }], ['stronger', { strength: 0.31 }], ['another kind', { type: 'blackout' }],
    ['another colour', { color: '#fff' }], ['a property nobody thought of', { someday: 1 }],
  ])('never gives it back for a mark that is %s', (_, change) => {
    const store = kept();
    store.keep(file, 0, marksKey([box]), picture());
    expect(store.take(0, marksKey([{ ...box, ...change }]))).toBeUndefined();
  });

  it('never gives it back when a mark was added, taken away or put in another order', () => {
    const store = kept();
    const other = { ...box, id: 'b', left: 50 };
    store.keep(file, 0, marksKey([box, other]), picture());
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
    store.keep(file, 0, marksKey([box]), picture());
    store.open(new ArrayBuffer(8), [0]);
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });

  it('takes nothing from a save that began with the file before', () => {
    const store = kept();
    const next = new ArrayBuffer(8);
    store.open(next, [0]);
    store.keep(file, 0, marksKey([box]), picture());
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });

  it('lets go of a page that has no marks any more', () => {
    const store = kept();
    store.keep(file, 0, marksKey([box]), picture());
    store.open(file, [1]);
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });

  it('stays within its limit, keeping what it has rather than making room', () => {
    const store = kept(250);
    for (const page of [0, 1, 2]) store.keep(file, page, marksKey([box]), picture());
    expect([0, 1, 2].map((page) => store.take(page, marksKey([box])) !== undefined)).toEqual([true, true, false]);
  });

  it('counts a page drawn again once', () => {
    const store = kept(250);
    for (let i = 0; i < 5; i += 1) store.keep(file, 0, marksKey([{ ...box, left: i }]), picture());
    store.keep(file, 1, marksKey([box]), picture());
    expect(store.take(1, marksKey([box]))).toBeDefined();
  });

  it('says which marks still need drawing', () => {
    const store = kept();
    const [same, moved] = [box, { ...box, id: 'b', pageIndex: 1 }];
    store.keep(file, 0, marksKey([same]), picture());
    store.keep(file, 1, marksKey([moved]), picture());
    expect(store.missing(file, [same, { ...moved, left: 1 }])).toEqual([{ ...moved, left: 1 }]);
    expect(store.missing(new ArrayBuffer(8), [same])).toEqual([same]);
  });

  it('holds nothing once closed, even for a save of its file still on its way', () => {
    const store = kept();
    store.close();
    store.open(file, [0]);
    store.keep(file, 0, marksKey([box]), picture());
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });

  it('is empty once cleared, and takes nothing until a save opens it again', () => {
    const store = kept();
    store.keep(file, 0, marksKey([box]), picture());
    store.clear();
    store.keep(file, 0, marksKey([box]), picture());
    expect(store.take(0, marksKey([box]))).toBeUndefined();
  });
});
