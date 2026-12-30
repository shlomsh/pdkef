import { describe, expect, it, vi } from 'vitest';
import { toEntry, type Model } from './mergeModel.ts';
import { readAgain } from './readAgain.ts';

const file = (name: string) => new File(['x'], name, { type: 'application/pdf' });

describe('readAgain (PDK-163)', () => {
  it('reads only the files there was no memory left for, as if just added', () => {
    const fine = { ...toEntry(file('a.pdf')), pageCount: 2 };
    const broken = { ...toEntry(file('b.pdf')), error: 'unreadable' as const };
    const starved = { ...toEntry(file('c.pdf')), error: 'unreadable' as const, outOfMemory: true };
    let model = { entries: [fine, broken, starved], plan: [] } as unknown as Model;
    const inspect = vi.fn();
    expect(readAgain(model.entries, (update) => { model = update(model); }, inspect)).toBe(true);
    expect(inspect.mock.calls.map(([entry]) => entry.file.name)).toEqual(['c.pdf']);
    expect(model.entries.map((e) => e.error)).toEqual([null, 'unreadable', null]);
    expect(model.entries[2].outOfMemory).toBe(false);
  });

  it('does nothing when no file is waiting', () => {
    const amend = vi.fn();
    expect(readAgain([toEntry(file('a.pdf'))], amend, vi.fn())).toBe(false);
    expect(amend).not.toHaveBeenCalled();
  });
});
