// oxlint-disable landmines/colocated-tests -- the subject is the Unlock button and field CSS, read from disk
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../../../..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^{}]*)\\}`));
  if (!match) throw new Error(`no rule for ${selector}`);
  return match[1];
}

const tokens = ruleBody(read('src/styles/global.css').replace(/^[\s\S]*?(?=:root\s*\{)/, ''), ':root');

function luminanceOf(declarations, property) {
  const name = declarations.match(new RegExp(`(?<![\\w-])${property}\\s*:\\s*var\\((--[\\w-]+)\\)`))?.[1];
  const hex = tokens.match(new RegExp(`${name}\\s*:\\s*#([0-9a-fA-F]{6})\\s*;`))?.[1];
  if (!hex) throw new Error(`${property}: no hex token for ${name}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('Unlock button and password field', () => {
  it('keeps the disabled primary action readable (4.5:1)', () => {
    const rule = ruleBody(read('src/shell/PdfTool.module.css'), '.tool-primary-action:disabled');
    const [dark, light] = [luminanceOf(rule, 'color'), luminanceOf(rule, 'background(?:-color)?')].sort((a, b) => a - b);
    expect((light + 0.05) / (dark + 0.05)).toBeGreaterThanOrEqual(4.5);
  });

  it('types the password in the page font', () => {
    const rule = ruleBody(read('src/tools/security/PdfSecurityTool.module.css'), '.unlock-password-input');
    expect(rule).toMatch(/(?<![\w-])font(-family)?\s*:\s*inherit\s*;/);
  });
});
