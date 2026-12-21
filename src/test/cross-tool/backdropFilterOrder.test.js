// oxlint-disable landmines/colocated-tests -- the subject is every stylesheet under src/, read from disk
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// The production CSS minifier keeps only the last of backdrop-filter / -webkit-backdrop-filter.
// If the prefixed one is last, Chrome gets no blur, so the standard property must come last.
const ROOT = join(import.meta.dirname, '../../..');
const files = readdirSync(join(ROOT, 'src'), { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile() && /\.(css|astro)$/.test(d.name))
  .map((d) => join(d.parentPath, d.name));

const blank = (text) => text.replace(/[^\n]/g, ' ');

// Offsets are preserved, so a match maps straight back to its line.
function stylesOnly(file, source) {
  let css = source;
  if (file.endsWith('.astro')) {
    css = blank(source);
    for (const m of source.matchAll(/(<style\b[^>]*>)([\s\S]*?)<\/style>/g)) {
      const start = m.index + m[1].length;
      css = css.slice(0, start) + m[2] + css.slice(start + m[2].length);
    }
  }
  return css.replace(/\/\*[\s\S]*?\*\//g, blank);
}

function offendersIn(file) {
  const css = stylesOnly(file, readFileSync(file, 'utf8'));
  const found = [];
  for (const block of css.matchAll(/\{([^{}]*)\}/g)) {
    const prefixed = [...block[1].matchAll(/(?<![\w-])-webkit-backdrop-filter\s*:/g)].at(-1);
    if (!prefixed) continue;
    const standard = [...block[1].matchAll(/(?<![\w-])backdrop-filter\s*:/g)].at(-1);
    if (standard && standard.index > prefixed.index) continue;
    const line = css.slice(0, block.index + 1 + prefixed.index).split('\n').length;
    found.push(`${relative(ROOT, file)}:${line}`);
  }
  return found;
}

describe('backdrop-filter survives CSS minification', () => {
  it('declares the standard property after the -webkit- one in every rule', () => {
    const offenders = files.flatMap(offendersIn).sort();
    expect(offenders, `Put backdrop-filter after -webkit-backdrop-filter:\n${offenders.join('\n')}`).toEqual([]);
  });
});
