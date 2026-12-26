import { describe, expect, it, vi } from 'vitest';
// Imported here too so the re-imports below only re-evaluate them.
import '#editor/text/fontCoverageLookup.js';
import './fontCoverageData.ts';

describe('fontCoverageData', () => {
  it('is what lets text be checked: the lookup refuses to guess without it', async () => {
    // vitest.config.js has already registered the table; start from fresh modules.
    vi.resetModules();
    const { fontFileHasGlyph } = await import('#editor/text/fontCoverageLookup.js');
    expect(() => fontFileHasGlyph('Arimo-Regular.ttf', 65)).toThrow(/not loaded/);
    await import('./fontCoverageData.ts');
    expect(fontFileHasGlyph('Arimo-Regular.ttf', 65)).toBe(true);
  });
});
