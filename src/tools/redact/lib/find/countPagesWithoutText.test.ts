import { describe, expect, it } from 'vitest';
import { countPagesWithoutText } from './countPagesWithoutText.ts';

const page = (text: string) => ({ text: { text } });

describe('countPagesWithoutText', () => {
  it('counts empty and whitespace-only pages', () => {
    expect(countPagesWithoutText([page(''), page(' \n\t'), page('name')])).toBe(2);
  });

  it('is zero before any page is read', () => {
    expect(countPagesWithoutText([])).toBe(0);
  });
});
