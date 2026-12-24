import { describe, expect, it } from 'vitest';
import { askAfter, heldAskView, stillInText, type SaveAsking } from './saveAsk.ts';
import type { Finding, TermResult } from './check/types.ts';

const asking: SaveAsking = { action: 'download', at: 'toolbar' };
const found = (...findings: Finding[]) => ({ results: [{ term: { label: 'Dana Example' }, findings } as TermResult] });
const bookmark = (placeIndex: number): Finding => ({ kind: 'in-place', place: 'bookmark', placeIndex, text: 'Dana Example' });
const none = { places: 0, covers: 0, pieces: 0 };

describe('askAfter', () => {
  it('waits for an answer, and a second press asks again', () => {
    expect(askAfter(null, { type: 'SAVE_ASKED', asking }, false)).toBe(asking);
    expect(askAfter(asking, { type: 'ANNOUNCED' }, false)).toBe(asking);
    expect(askAfter(asking, { type: 'SELECTION_CLEARED' }, false)).toBe(asking);
  });

  it('goes when the person answers, moves on to something else, or changes the document', () => {
    for (const type of ['SAVE_ASK_CLOSED', 'PLACES_LET_GO', 'PLACES_RESUMED', 'BOX_SELECTED', 'TOOL_ARMED', 'ESCAPED', 'EXPORT_STARTED', 'FILE_INITIALIZED']) {
      expect(askAfter(asking, { type }, false), type).toBeNull();
    }
    expect(askAfter(asking, { type: 'UNDONE' }, true)).toBeNull();
  });
});

describe('what the question says', () => {
  it('counts the places left', () => {
    expect(stillInText(1)).toBe('Still in 1 other place');
    expect(stillInText(4)).toBe('Still in 4 other places');
  });

  it('names the one place nobody sees, with its page where it has one', () => {
    expect(heldAskView(found(bookmark(0)), { ...none, places: 1 })).toEqual({ text: 'Still in a bookmark', help: 'Remove it' });
    expect(heldAskView(found({ kind: 'in-place', place: 'comment', placeIndex: 3, text: 'Dana Example', pageIndex: 1 }), { ...none, places: 1 }).text).toBe('Still in a comment, page 2');
    expect(heldAskView(found({ kind: 'in-text', pageIndex: 2, holds: 'unseen' }), { ...none, covers: 1 })).toEqual({ text: 'Still in the text of page 3', help: 'Cover it too' });
  });

  it('counts several, one place once however many phrases are in it', () => {
    const twoPhrases = { results: [...found(bookmark(0)).results, ...found(bookmark(0)).results] };
    expect(heldAskView(twoPhrases, { ...none, places: 1 }).text).toBe('Still in a bookmark');
    expect(heldAskView(found(bookmark(0), bookmark(1)), { ...none, places: 2 })).toEqual({ text: 'Still in 2 other places', help: 'Remove them' });
  });

  it('says a page for words in plain sight, and how they would go', () => {
    expect(heldAskView(found({ kind: 'visible-in-picture', pageIndex: 59 }), { ...none, covers: 1 })).toEqual({ text: 'Still on page 60', help: 'Cover it too' });
    expect(heldAskView(found({ kind: 'in-text', pageIndex: 4 }), { ...none, pieces: 2 }).help).toBe('Delete them too');
  });

  it('offers one Fix it for a mix, and nothing where nothing can be done', () => {
    expect(heldAskView(found(bookmark(0), { kind: 'in-text', pageIndex: 2, holds: 'unseen' }), { ...none, places: 1, covers: 1 }).help).toBe('Fix it');
    expect(heldAskView(found({ kind: 'in-place', place: 'field', placeIndex: 0, text: 'Dana Example', removable: false }), none)).toEqual({ text: 'Still in a form field', help: null });
  });
});
