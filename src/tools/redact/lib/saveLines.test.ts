import { describe, expect, it } from 'vitest';
import { saveLines } from './saveLines.ts';
import { englishRedactMessages } from '../messages.ts';
import { hebrewRedactMessages } from './hebrew/messages.ts';
import { indonesianRedactMessages } from './indonesian/messages.ts';
import { englishSavingMessages } from './saving/messages.ts';
import type { SaveDetail } from './saveWork.ts';

const EVERY_STEP: (SaveDetail | null)[] = [
  null, { step: 'open' }, { step: 'delete', page: 3 }, { step: 'cover', page: 7, box: 48, boxes: 210 }, { step: 'draw', page: 2, pages: 9 },
  { step: 'write' }, { step: 'check' }, { step: 'check', page: 7, pages: 30 },
];
const lines = (detail: SaveDetail | null, messages = englishRedactMessages, again = false) => saveLines({ fraction: 0.426, detail, again }, 'a.pdf', messages);

describe('saveLines', () => {
  it('names the file, the share done, and the box or page it is on', () => {
    expect(lines({ step: 'cover', page: 7, box: 48, boxes: 210 })).toEqual({ title: 'Saving a.pdf', pct: '43%', detail: 'Covering box 48 of 210, on page 7' });
    expect(lines({ step: 'check', page: 7, pages: 30 }).detail).toBe('Checking page 7 of 30 for anything left behind');
    expect(lines(null, englishRedactMessages, true).title).toBe('Saving a.pdf again, without those file details');
  });

  it.each([['English', englishRedactMessages], ['Hebrew', hebrewRedactMessages], ['Indonesian', indonesianRedactMessages]])('fills every place in %s', (_, messages) => {
    // The same places to fill as in English, so no count is dropped in a translation.
    const places = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(englishSavingMessages) as (keyof typeof englishSavingMessages)[]) expect(places(messages.saving[key]), key).toEqual(places(englishSavingMessages[key]));
    for (const detail of EVERY_STEP) for (const again of [false, true]) expect(Object.values(lines(detail, messages, again)).join(' ')).not.toMatch(/[{}]|undefined/);
  });
});
