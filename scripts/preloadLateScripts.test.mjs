import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addPreloads, lateScripts, preloadLateScripts } from './preloadLateScripts.mjs';

const files = new Map(Object.entries({
  'shared/redact-tool.js': 'import{a}from"./editor-core.js";import{b}from"./ui.js";import("./redact-late.js");',
  'shared/editor-core.js': 'import{c}from"./tools-common.js";',
  'shared/tools-common.js': 'import{d}from"./ui.js";',
  'shared/ui.js': 'export{d};',
  'shared/redact-late.js': 'export{};',
  'site/client.js': 'import{d}from"../shared/ui.js";',
}));
const view = { files, paths: new Set(files.keys()) };
const page = (main, tool = 'redact-tool') => `<head><link rel="stylesheet" href="/a.css"></head><body>${main}<astro-island component-url="/shared/${tool}.js" renderer-url="/site/client.js"></astro-island><script type="module" src="/shared/ui.js"></script></body>`;
const TOOL = page('<main data-tool-page></main>');
const LINKS = '<link rel="modulepreload" href="/shared/editor-core.js"><link rel="modulepreload" href="/shared/tools-common.js">';

it('lists what a page imports at any depth, leaving out files it names and lazy ones', () => {
  expect(lateScripts(TOOL, view)).toEqual(['/shared/editor-core.js', '/shared/tools-common.js']);
});

it('puts the links at the end of the head, after the stylesheets', () => {
  expect(addPreloads(TOOL, lateScripts(TOOL, view))).toBe(TOOL.replace('</head>', `${LINKS}</head>`));
});

describe('preloadLateScripts', () => {
  let dist;
  const build = (pages) => {
    dist = fs.mkdtempSync(path.join(os.tmpdir(), 'late-scripts-'));
    for (const [name, text] of [...files, ...Object.entries(pages)]) {
      fs.mkdirSync(path.dirname(path.join(dist, name)), { recursive: true });
      fs.writeFileSync(path.join(dist, name), text);
    }
  };
  afterEach(() => fs.rmSync(dist, { recursive: true, force: true }));

  it('rewrites tool pages and leaves the others alone', () => {
    const other = page('<main></main>');
    build({ 'redact/index.html': TOOL, 'index.html': other });
    expect(preloadLateScripts(dist)).toEqual({ changed: 1, without: [] });
    expect(fs.readFileSync(path.join(dist, 'redact/index.html'), 'utf8')).toContain(`${LINKS}</head>`);
    expect(fs.readFileSync(path.join(dist, 'index.html'), 'utf8')).toBe(other);
  });

  it('names a tool page that had nothing to preload', () => {
    build({ 'redact/index.html': TOOL, 'odd/index.html': page('<main data-tool-page></main>', 'ui') });
    expect(preloadLateScripts(dist)).toEqual({ changed: 1, without: ['odd/index.html'] });
  });
});
