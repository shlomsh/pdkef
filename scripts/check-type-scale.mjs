#!/usr/bin/env node
/* PDK-191: a tool screen with a file open uses three text sizes, the
   `--type-ui-*` tokens in src/styles/global.css. This fails on a font size
   written as a length in any stylesheet under src/tools, src/shell or
   src/editor-ui. The verb/ drawings of the empty state are not a loaded
   screen and are skipped; every other exception is listed with its reason in
   scripts/type-scale-allowlist.json. */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOTS = ['src/tools', 'src/shell', 'src/editor-ui'];
const LENGTH = /(?<![\w.-])(?:\d*\.)?\d+(?:rem|em|px|pt|vw|cqi)\b/;
const blank = (s) => s.replace(/[^\n]/g, ' ');

/** Pure: every font size with a length of its own, as {line, value}. */
export function findSizes(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, blank);
  const out = [];
  for (const m of text.matchAll(/(?<![\w-])(font|font-size)\s*:\s*([^;}]+)/g)) {
    const value = m[2].trim();
    // In the shorthand the size comes before the line height and the family.
    const size = m[1] === 'font' ? value.split(/\/|,/)[0] : value;
    if (/^(?:min|max|calc)?\(?var\(--type-ui[\w-]*\)\)?$/.test(size) || !LENGTH.test(size)) continue;
    out.push({ line: text.slice(0, m.index).split('\n').length, value });
  }
  return out;
}

/** Pure: `files` is {path: css}; allowlist entries are {path, value, reason}. */
export function checkFiles(files, allowlist) {
  const failures = [];
  const used = new Set();
  for (const [path, css] of Object.entries(files)) {
    for (const { line, value } of findSizes(css)) {
      const idx = allowlist.findIndex((a) => a.path === path && a.value === value);
      if (idx >= 0) used.add(idx);
      else failures.push(`${path}:${line} ${value}`);
    }
  }
  return { failures, stale: allowlist.filter((_, i) => !used.has(i)).map((a) => `stale allowlist entry ${a.path} ${a.value}`) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(fileURLToPath(import.meta.url), '..', '..');
  const allowlist = JSON.parse(readFileSync(join(root, 'scripts/type-scale-allowlist.json'), 'utf8'));
  const files = {};
  for (const dir of ROOTS) {
    for (const entry of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
      if (!entry.name.endsWith('.css')) continue;
      const path = relative(root, join(entry.parentPath, entry.name));
      if (!path.includes('/verb/')) files[path] = readFileSync(join(root, path), 'utf8');
    }
  }
  const { failures, stale } = checkFiles(files, allowlist);
  if (failures.length || stale.length) {
    console.error('❌ Type scale: use --type-ui-small, --type-ui or --type-ui-strong (docs/ux-design-guidelines.md §21).');
    for (const f of [...failures, ...stale]) console.error(`   ${f}`);
    process.exit(1);
  }
  console.log(`✅ Type scale: ${Object.keys(files).length} stylesheets use the three tool sizes (${allowlist.length} listed exceptions).`);
}
