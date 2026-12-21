import { describe, expect, it } from 'vitest';
import { scrubMessage } from './errorMessage.ts';

describe('scrubMessage', () => {
  it('keeps a code-shaped quoted identifier', () => {
    const m = "undefined is not an object (evaluating 'page.getOrInsertComputed')";
    expect(scrubMessage(m)).toBe(m);
  });
  it('replaces a quoted run with spaces', () => {
    expect(scrubMessage("Cannot read properties of undefined (reading 'Student Social Security Number')"))
      .toBe("Cannot read properties of undefined (reading '...')");
  });
  it('drops path-shaped and filename tokens', () => {
    expect(scrubMessage('failed /home/me/private.pdf then tax2024.pdf ok')).toBe('failed ... then ... ok');
  });
  it('collapses whitespace, strips non-printable ASCII and caps at 200', () => {
    expect(scrubMessage('a\n\tbéc')).toBe('a bc');
    expect(scrubMessage('x'.repeat(500))).toHaveLength(200);
  });
  // PDK-170: Merge's MergeSourceFileGone ended at `oth`, mid-fact, and the facts after it were lost.
  it('never cuts a fact: whole facts go from the end, and it says how many', () => {
    const facts = Array.from({ length: 20 }, (_, i) => `fact_${i}=value_${i}`);
    const message = `A file added to Merge could not be read again: ${facts.join(' ')}`;
    const scrubbed = scrubMessage(message);
    expect(scrubbed.length).toBeLessThanOrEqual(200);
    const match = /^(.*) \(\+(\d+) more\)$/.exec(scrubbed);
    expect(match).not.toBeNull();
    const kept = match![1]!.split(': ')[1]!.split(' ');
    expect(kept).toEqual(facts.slice(0, kept.length));
    expect(kept.length + Number(match![2])).toBe(facts.length);
  });
  it('leaves a message that fits as it is', () => {
    const m = `${'a'.repeat(99)} ${'b'.repeat(100)}`;
    expect(scrubMessage(m)).toBe(m);
  });
});
