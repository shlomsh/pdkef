// MEM-41: the home-bundle guard of check-lazy-modules.js must prove it looked: the chunk exists, the home pages
// are derived from the layout's marker, and each of them loads the chunk on first paint.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { coverageTableErrors, driveBundleErrors, homeBundleErrors, homePagesOf, PAGE_COPY_MARK, pageCopyErrors, SIGNALS_MARK, signalsErrors } from './check-lazy-modules.js';
import { tools } from '../src/data/tools.js';

const MARK = '<main id="home-content"></main>';
const page = (script, body = '') => `<html><body>${body}<script type="module" src="${script}"></script></body></html>`;

/** A small synthetic dist/ that passes; a test overrides one file (null removes it). */
function dist(overrides = {}) {
  const files = new Map([
    ['index.html', page('/shared/home.js', MARK)],
    ['he/index.html', page('/shared/home.js', MARK)],
    ['sign/index.html', page('/site/site.js')],
    ['site/site.js', ''],
    ['shared/ui.js', ''],
    ['shared/home.js', 'import"/shared/ui.js";'],
    ...Object.entries(overrides),
  ]);
  for (const [name, value] of [...files]) if (value === null) files.delete(name);
  return { files, paths: [...files.keys()] };
}
const errorsOf = (view) => homeBundleErrors(view).join('\n');

describe('homeBundleErrors', () => {
  it('passes when the chunk is built, the home pages load it and no other page does', () => {
    expect(homeBundleErrors(dist())).toEqual([]);
  });

  it('fails when no file in dist/shared matches the home chunk', () => {
    expect(errorsOf(dist({ 'shared/home.js': null }))).toMatch(/No file in dist\/shared matches/);
  });

  it('fails when the site root does not load the home chunk on first paint', () => {
    expect(errorsOf(dist({ 'index.html': page('/site/site.js', MARK) }))).toMatch(/^\/ is a home page .* does not load the home bundle/m);
  });

  it('fails when no page carries the home marker, instead of treating nothing as the home pages', () => {
    expect(errorsOf(dist({ 'index.html': page('/shared/home.js'), 'he/index.html': page('/shared/home.js') }))).toMatch(/No built page carries/);
  });

  it('derives the home pages from the marker, not from where the bundle loads', () => {
    expect([...homePagesOf(dist().files)].sort()).toEqual(['', 'he']);
  });

  it('keeps the old rule: a page without the marker that loads the bundle fails', () => {
    expect(errorsOf(dist({ 'sign/index.html': page('/shared/home.js') }))).toMatch(/\/sign\/ loads home\.js/);
  });
});

describe('pageCopyErrors (the tool pages\' copy stays out of the client files)', () => {
  it('fails on a script that carries the registry, not on a page that shows it', () => {
    expect(pageCopyErrors(dist({ 'index.html': page('/shared/home.js', MARK + PAGE_COPY_MARK) }))).toEqual([]);
    expect(pageCopyErrors(dist({ 'shared/home.js': `[{${PAGE_COPY_MARK}:"Sign a PDF"}]` })).join()).toMatch(/dist\/shared\/home\.js carries/);
  });

  it('looks for a field the registry still has', () => {
    for (const tool of tools) expect(tool).toHaveProperty(PAGE_COPY_MARK);
  });
});

describe('signalsErrors (PDK-37: no island is passed a signal, so @preact/signals stays out of the client files)', () => {
  const view = (entries) => ({ files: new Map(entries), paths: entries.map(([name]) => name) });

  it('passes on client files and pages without signals code', () => {
    // The island renderer reads `dataset.preactSignals` whether or not the library is there.
    expect(signalsErrors(view([['site/client.js', 'e.dataset.preactSignals'], ['sign/index.html', '<astro-island></astro-island>']]))).toEqual([]);
  });

  it('fails when a client file carries the library, wherever it was emitted', () => {
    for (const name of ['shared/ui.js', 'site/client.js', '_astro/worker-abc.js']) {
      expect(signalsErrors(view([[name, 'var i=Symbol.for(`preact-signals`);']])).join()).toContain(name);
    }
  });

  it('fails when a page hands an island a signal, which the build can no longer hydrate', () => {
    expect(signalsErrors(view([['sign/index.html', '<astro-island data-preact-signals="{}"></astro-island>']])).join()).toContain('sign/index.html');
  });

  it('looks for a mark the installed library really carries', () => {
    const entry = createRequire(import.meta.url).resolve('@preact/signals-core');
    expect(fs.readFileSync(entry, 'utf8')).toContain(SIGNALS_MARK);
  });
});

describe('driveBundleErrors (PDK-37: /drive/ downloads no tool code on first paint)', () => {
  const view = (driveImports, extra = {}) => {
    const files = new Map([
      ['drive/index.html', page('/site/DriveOpen.js')],
      ['site/DriveOpen.js', driveImports],
      ['shared/ui.js', ''],
      ['shared/tools-common.js', ''],
      ...Object.entries(extra),
    ]);
    for (const [name, value] of [...files]) if (value === null) files.delete(name);
    return { files, paths: [...files.keys()] };
  };

  it('passes when the Drive panel imports only the UI glue', () => {
    expect(driveBundleErrors(view('import"../shared/ui.js";'))).toEqual([]);
  });

  it('fails when it statically imports the tools\' shared file', () => {
    expect(driveBundleErrors(view('import{a}from"../shared/tools-common.js";')).join()).toContain('tools-common.js');
  });

  it('fails when it statically imports the editors\' code or one tool\'s', () => {
    for (const name of ['editor-core.js', 'sign-tool.js']) {
      expect(driveBundleErrors(view(`import"../shared/${name}";`, { [`shared/${name}`]: '' })).join()).toContain(name);
    }
    // /open/'s island, which /drive/ shows too: "tools", not a tool.
    expect(driveBundleErrors(view('import"../shared/open-tools.js";', { 'shared/open-tools.js': '' }))).toEqual([]);
  });

  it('fails when the tools\' shared file is not built under that name, instead of passing blind', () => {
    expect(driveBundleErrors(view('import"../shared/ui.js";', { 'shared/tools-common.js': null })).join()).toMatch(/No dist\/shared\/tools-common\.js/);
  });

  it('fails when there is no /drive/ page to look at', () => {
    expect(driveBundleErrors({ files: new Map(), paths: [] }).join()).toMatch(/drive\/index\.html is missing/);
  });
});

describe('coverageTableErrors (only Sign checks text, so only Sign downloads the glyph table)', () => {
  const view = (entries) => ({ files: new Map(entries), paths: entries.map(([name]) => name) });
  const table = 'var t={"Arimo-Regular.ttf":[[0,0]]}';

  it('passes when the table is in sign-tool.js alone', () => {
    expect(coverageTableErrors(view([['shared/sign-tool.js', table], ['shared/editor-core.js', 'Arimo-Regular.ttf']]))).toEqual([]);
  });

  it('fails when the table is back in a shared file, or is not found at all', () => {
    expect(coverageTableErrors(view([['shared/editor-core.js', table]])).join()).toContain('dist/shared/editor-core.js');
    expect(coverageTableErrors(view([['shared/sign-tool.js', '']])).join()).toContain('no built file');
  });
});
