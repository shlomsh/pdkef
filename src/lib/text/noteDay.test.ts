import { describe, expect, it } from 'vitest';
import { noteDay } from './noteDay.ts';

describe('noteDay', () => {
  it('writes the stored UTC day in the page language', () => {
    expect(noteDay('2026-12-22', 'en')).toBe('Dec 22, 2026');
    expect(noteDay('2026-12-22', 'he')).toMatch(/22.*2026/);
  });
  it('falls back to the stored day for a locale the browser cannot format', () => {
    expect(noteDay('2026-12-22', 'not a locale')).toBe('2026-12-22');
  });
});
