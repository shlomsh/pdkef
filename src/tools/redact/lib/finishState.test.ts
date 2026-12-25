import { describe, expect, it } from 'vitest';
import { finishCleanedText, finishCountText, finishLookText, finishStatusText, finishUnreadText, type FinishFacts } from './finishState.ts';
import { englishRedactMessages as t } from '../messages.ts';

const base: FinishFacts = {
  phase: 'ready', progress: 0, fileName: 'redacted_x.pdf', pageCount: 2, boxCount: 0, deletionCount: 0, fileSize: null,
};
const f = (o: Partial<FinishFacts>): FinishFacts => ({ ...base, ...o });

describe('finishStatusText', () => {
  it('shows rounded progress while exporting', () => {
    expect(finishStatusText(f({ phase: 'exporting', progress: 0.4 }))).toBe('Saving redacted_x.pdf… 40%');
    expect(finishStatusText(f({ phase: 'exporting', progress: 0.456 }))).toBe('Saving redacted_x.pdf… 46%');
  });
  it('clamps progress', () => {
    expect(finishStatusText(f({ phase: 'exporting', progress: 2 }))).toBe('Saving redacted_x.pdf… 100%');
    expect(finishStatusText(f({ phase: 'exporting', progress: -1 }))).toBe('Saving redacted_x.pdf… 0%');
  });
  it('says what was saved, with page plurals', () => {
    expect(finishStatusText(f({ phase: 'saved' }))).toBe('Saved redacted_x.pdf · 2 pages');
    expect(finishStatusText(f({ phase: 'saved', pageCount: 1 }))).toBe('Saved redacted_x.pdf · 1 page');
  });
  it('adds the size once the file is saved', () => {
    expect(finishStatusText(f({ phase: 'saved', fileSize: 2048 }))).toBe('Saved redacted_x.pdf · 2 pages · 2.0 KB');
  });
  it('names a saved picture with its size and no page count (RED-77)', () => {
    expect(finishStatusText(f({ phase: 'saved', picture: true, fileName: 'redacted_shot.png', pageCount: 1, fileSize: 2048 })))
      .toBe('Saved redacted_shot.png · 2.0 KB');
  });
  it('shows the check\'s own percent while it checks the copy (PDK-179)', () => {
    expect(finishStatusText(f({ phase: 'checking', progress: 0.42 }))).toBe('Checking redacted_x.pdf for anything left behind… 42%');
  });
  it('says the copy was held (PDK-179)', () => {
    expect(finishStatusText(f({ phase: 'held' }))).toBe('I held redacted_x.pdf back. Something you meant to hide is still in it.');
  });
  it('says how to go on, not that it was saved, while a copy waits for the next tool', () => {
    expect(finishStatusText(f({ phase: 'saved', waitsFor: 'sign' }))).toBe('Your file is ready. Press “Sign it” again to go on.');
  });
  it('says a change stopped the download', () => {
    expect(finishStatusText(f({ phase: 'cancelled' }))).toBe('You changed something, so that download stopped. Download again when ready.');
  });
  it('is null for empty and ready', () => {
    expect(finishStatusText(f({ phase: 'empty' }))).toBeNull();
    expect(finishStatusText(f({ phase: 'ready' }))).toBeNull();
  });
});

describe('finishCountText', () => {
  it('joins boxes and deletions', () => {
    expect(finishCountText(f({ boxCount: 3, deletionCount: 1 }))).toBe('Saves with 3 boxes and 1 deletion');
  });
  it('handles one kind alone and singular', () => {
    expect(finishCountText(f({ boxCount: 1 }))).toBe('Saves with 1 box');
    expect(finishCountText(f({ deletionCount: 2 }))).toBe('Saves with 2 deletions');
  });
  it('is null when both are zero', () => {
    expect(finishCountText(f({}))).toBeNull();
  });
});

describe('finishLookText', () => {
  it('asks for a look once saved', () => {
    expect(finishLookText(f({ phase: 'saved' }))).toBe(t.finish.lookOver);
  });
  it('says the copy went ahead unchecked, and why', () => {
    expect(finishLookText(f({ phase: 'saved', unchecked: 'failed' }))).toBe(t.check.failed);
    expect(finishLookText(f({ phase: 'saved', unchecked: 'updated' }))).toBe(t.check.updated);
  });
  it('is null unless saved', () => {
    for (const phase of ['empty', 'ready', 'exporting', 'checking', 'held', 'cancelled'] as const) {
      expect(finishLookText(f({ phase, unchecked: 'failed' }))).toBeNull();
    }
  });
});

describe('finishUnreadText (PDK-251)', () => {
  const nothing = { structure: false, unusedParts: false, coveredWords: [] };
  const say = (unread: FinishFacts['unread']) => finishUnreadText(f({ phase: 'saved', unread }));
  it('names only the parts that were not read', () => {
    expect(say({ ...nothing, structure: true })).toBe("I couldn't check all of this copy. I didn't get to look for anything hidden behind its pages.");
    expect(say({ ...nothing, unusedParts: true })).toBe("I couldn't check all of this copy. I didn't get to read the parts of the file no page shows.");
    expect(say({ ...nothing, coveredWords: [2] })).toBe("I couldn't check all of this copy. I couldn't read the words under your boxes on page 3, so I didn't look for them in the rest of the file.");
    expect(say({ ...nothing, coveredWords: [2, 6] })).toContain('on pages 3 and 7, so');
  });
  it('says nothing when everything was read, or before the save', () => {
    expect(say(null)).toBeNull();
    expect(finishUnreadText(f({ phase: 'held', unread: { ...nothing, structure: true } }))).toBeNull();
  });
});

describe('finishCleanedText', () => {
  it('says which file details Redact took out, once saved', () => {
    expect(finishCleanedText(f({ phase: 'saved', cleaned: 'title' }))).toBe("I also removed the file's title. It had the same words in it.");
    expect(finishCleanedText(f({ phase: 'saved', cleaned: 'details' }))).toBe('I also removed the file details that had the same words in them.');
  });
  it('says nothing when none were taken out, or before the save', () => {
    expect(finishCleanedText(f({ phase: 'saved' }))).toBeNull();
    expect(finishCleanedText(f({ phase: 'held', cleaned: 'title' }))).toBeNull();
  });
});
