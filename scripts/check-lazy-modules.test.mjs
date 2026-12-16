// MEM-41: the home-bundle guard of check-lazy-modules.js must prove it looked: the chunk exists, the home pages
// are derived from the layout's marker, and each of them loads the chunk on first paint.
import { describe, expect, it } from 'vitest';
import { homeBundleErrors, homePagesOf } from './check-lazy-modules.js';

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
    expect(errorsOf(dist({ 'index.html': page('/site/site.js', MARK) }))).toMatch(/\/\/ is a home page .* does not load the home bundle/);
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
