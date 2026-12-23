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
