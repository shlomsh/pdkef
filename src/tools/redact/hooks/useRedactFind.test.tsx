import { afterEach, describe, expect, it } from 'vitest';
import { act } from 'preact/test-utils';
import { mountRedactEditor, type MountedRedactEditor } from './redactEditor.test-helper.tsx';
import type { FindMatch } from '../lib/find/types.ts';

const match = (id: string, boxCount: number): FindMatch => ({
  id, pageIndex: 0, start: 0, end: 8, text: 'Jane Doe',
  boxes: Array.from({ length: boxCount }, (_, i) => ({ left: 10, top: 10 + i * 5, width: 20, height: 3 })),
});

describe('useRedactFind redactMatches', () => {
  let mounted: MountedRedactEditor;
  afterEach(() => mounted.unmount());

  const findSetIds = () => mounted.state().edits.elements.map((el) => (el as { findSetId?: string }).findSetId);

  it('gives every box added by one Redact all the same findSetId', () => {
    mounted = mountRedactEditor();
    act(() => { mounted.editor().findKit.redactMatches([match('0:0', 1), match('0:20', 1)]); });

    const ids = findSetIds();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
  });

  it('puts the two boxes of one match that wraps onto a second line in a set', () => {
    mounted = mountRedactEditor();
    act(() => { mounted.editor().findKit.redactMatches([match('0:0', 2)]); });

    const ids = findSetIds();
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBeTruthy();
    expect(ids[1]).toBe(ids[0]);
  });

  it('leaves a single box in no set', () => {
    mounted = mountRedactEditor();
    act(() => { mounted.editor().findKit.redactMatches([match('0:0', 1)]); });

    expect(findSetIds()).toEqual([undefined]);
  });

  it('covers with what was used last, whichever way it was used, until another is picked in the bar', () => {
    mounted = mountRedactEditor();
    const style = () => mounted.editor().findKit.find.redactStyle;
    const elements = () => mounted.state().edits.elements;
    const area = { left: 5, top: 60, width: 20, height: 4 };
    expect(style()).toBe('blackout');
    act(() => { mounted.editor().editing.commitDrawn(0, 'whiteout', area); });
    expect(style()).toBe('whiteout');
    act(() => { mounted.editor().findKit.redactMatches([match('0:0', 1)]); });
    // It follows its own page's colour, as a drawn one does.
    expect(elements()[1]).toMatchObject({ type: 'whiteout', colorMode: 'auto' });

    act(() => mounted.editor().findKit.find.setRedactStyle('blur'));
    expect(style()).toBe('blur');
    act(() => { mounted.editor().findKit.redactMatches([match('0:20', 1)]); });
    expect(elements()[2]).toMatchObject({ type: 'blur' });
    act(() => { mounted.editor().editing.commitDrawn(0, 'blackout', area); });
    expect(style()).toBe('blackout');
    act(() => mounted.editor().editing.addStroke({ id: 'painted', type: 'blurStroke', pageIndex: 0, left: 5, top: 80, width: 20, height: 5, strength: 0.3, sizePt: 4, points: [[5, 80], [25, 85]] }));
    expect(style()).toBe('blur');
  });

  it('a Whiteout whose colour was picked by hand is copied with that colour', () => {
    mounted = mountRedactEditor();
    act(() => { mounted.editor().editing.commitDrawn(0, 'whiteout', { left: 5, top: 60, width: 20, height: 4 }); });
    act(() => mounted.editor().editing.pickColor(mounted.state().edits.elements[0]!.id, '#ffeecc'));
    act(() => { mounted.editor().findKit.redactMatches([match('0:0', 1)]); });
    expect(mounted.state().edits.elements[1]).toMatchObject({ type: 'whiteout', color: '#ffeecc' });
    expect(mounted.state().edits.elements[1]).not.toMatchObject({ colorMode: 'auto' });
  });

  it('PDK-179: each match can take its own style, and the whole lot is still one Undo', () => {
    mounted = mountRedactEditor();
    act(() => { mounted.editor().findKit.redactMatches([match('0:0', 1), match('0:20', 1), match('0:40', 1)], (m) => (
      m.id === '0:0' ? { type: 'blur', strength: 0.8 } : m.id === '0:20' ? { type: 'whiteout', color: '#f4f4f4', colorMode: 'auto' } : undefined
    )); });

    const made = mounted.state().edits.elements;
    expect(made[0]).toMatchObject({ type: 'blur', strength: 0.8 });
    expect(made[0]).not.toHaveProperty('color');
    expect(made[1]).toMatchObject({ type: 'whiteout', color: '#f4f4f4', colorMode: 'auto' });
    // No style given: the find bar's own, Blackout by default.
    expect(made[2]).toMatchObject({ type: 'blackout', color: '#000000' });
    act(() => mounted.editor().editing.undoLast());
    expect(mounted.state().edits.elements).toEqual([]);
  });
});
