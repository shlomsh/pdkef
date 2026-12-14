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
});
