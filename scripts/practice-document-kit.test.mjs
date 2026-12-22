import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GLOBAL_CSS_PATH, readColorTokens, resolvePalette } from './practice-document-kit.mjs';
import { PALETTE_TOKENS as FORM_TOKENS } from './practice-form-content.mjs';
import { PALETTE_TOKENS as LETTER_TOKENS } from './practice-letter-content.mjs';

describe('practice document colours', () => {
  it.each([['the form', FORM_TOKENS], ['the letter', LETTER_TOKENS]])("resolves every colour of %s from global.css's own :root block", (_, tokens) => {
    const palette = resolvePalette(fs.readFileSync(GLOBAL_CSS_PATH, 'utf8'), tokens);
    Object.keys(tokens).forEach((role) => {
      expect(palette).toHaveProperty(role);
      expect(palette[role]).toHaveLength(3);
      palette[role].forEach((component) => {
        expect(component).toBeGreaterThanOrEqual(0);
        expect(component).toBeLessThanOrEqual(1);
      });
    });
  });

  it('reads a literal #rrggbb token out of a fabricated :root block', () => {
    const cssText = ':root {\n  --color-text: #0b4c4c;\n}\n';
    expect(readColorTokens(cssText, ['--color-text'])).toEqual({ '--color-text': '#0b4c4c' });
  });

  it('throws when a requested token is missing from :root', () => {
    const cssText = ':root {\n  --color-text: #0b4c4c;\n}\n';
    expect(() => readColorTokens(cssText, ['--color-muted'])).toThrow(/--color-muted/);
  });

  it('throws when a token is not a literal #rrggbb hex (var()/rgba()/color-mix() indirection)', () => {
    const cssText = ':root {\n  --color-primary: rgba(0, 121, 121, 0.35);\n}\n';
    expect(() => readColorTokens(cssText, ['--color-primary'])).toThrow(/--color-primary/);
  });

  it('throws when the stylesheet has no top-level :root block at all', () => {
    expect(() => readColorTokens('.foo { color: red; }', ['--color-text'])).toThrow(/:root/);
  });
});
