import { beforeEach, describe, expect, it } from 'vitest';
import { noteEvent, resetTimelineForTests, timeline } from './timeline.ts';

beforeEach(resetTimelineForTests);

describe('timeline', () => {
  it('lists events oldest first with the second they happened, counting a repeat on the last one', () => {
    noteEvent('add_files', 3000);
    noteEvent('doc_err', 4000);
    noteEvent('doc_err', 9000);
    noteEvent('!TypeError@save_draft', 12_400);
    expect(timeline()).toEqual(['3s add_files', '4s doc_err x2', '12s !TypeError@save_draft']);
  });
  it('refuses anything that could be a file name or typed text', () => {
    for (const bad of ['my file.pdf', 'a/b', '', '1abc', 'x'.repeat(101)]) noteEvent(bad, 0);
    expect(timeline()).toEqual([]);
  });
  it('keeps the newest forty', () => {
    for (let i = 0; i < 45; i++) noteEvent(`e${i}`, 0);
    expect(timeline()).toHaveLength(40);
    expect(timeline()[0]).toBe('0s e5');
  });
});
