import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pageHash } from './pageHash.mjs';
import { describe, expect, it } from 'vitest';
import { brotliSizes, KNOWN_ORPHANS, closureBytes, findBudgetFailures, findUnstampedShared, findForeignIslands, checkPrecache, findMissingFiles, findMissingIslands, findOrphanedAssets, findUnhandledAssets, installPaths, installUrls, largestPageInstall, manifestIdentityProblems, distFontUrls, repoOnlyProblems, TOOL_ISLAND, readKeptStubs } from './check-precache-budget.mjs';

const sizes = { '/a.js': 600, '/b.js': 500, '/PdfAlpha.1.js': 300, '/PdfBeta.2.js': 400, '/shell.js': 100 };
const budgets = { shell: 1000, tool: 1000, home: 1000, open: 1000, other: 1000, shared: {}, install: 5000 };

describe('closureBytes', () => {
  it('sums the sizes of the listed files, counting a repeat once', () => {
    expect(closureBytes(['/a.js', '/b.js', '/a.js'], sizes)).toBe(1100);
  });
});

describe('findBudgetFailures', () => {
  it('names the page and its bytes when a closure is over budget', () => {
    const f = findBudgetFailures({ shell: ['/shell.js'], pages: { '/x/': ['/a.js', '/b.js'] }, toolPages: new Set(['/x/']), sizes, budgets });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('/x/');
    expect(f[0]).toContain('1100');
  });
  it('holds the shell to its own budget', () => {
    const f = findBudgetFailures({ shell: ['/a.js'], pages: {}, toolPages: new Set(), sizes, budgets: { ...budgets, shell: 500 } });
    expect(f[0]).toContain('shell');
    expect(f[0]).toContain('600');
  });
});

describe('shared files have limits of their own', () => {
  const sizes = { '/shared/site.js': 600, '/shared/ui.js': 700, '/b.js': 500 };
  const shared = { '/shared/site.js': 700, '/shared/ui.js': 800 };
  const run = (over) => findBudgetFailures({ shell: [], pages: { '/guide/': ['/shared/site.js', '/b.js'] }, toolPages: new Set(), sizes, budgets: { ...budgets, other: 550, shared, ...over } });
  it('leaves a shared file out of the page that carries it', () => {
    expect(run({})).toEqual([]);
  });
  it('names the shared file, not the page, when that file outgrows its limit', () => {
    expect(run({ shared: { ...shared, '/shared/site.js': 599 } })).toEqual(['/shared/site.js: 600 brotli bytes, budget 599']);
  });
  it('names the page when its own bytes are over', () => {
    const f = run({ other: 499 });
    expect(f).toHaveLength(1);
    expect(f[0]).toMatch(/^\/guide\/: closure without the shared files is 500 .*budget 499 \(heaviest asset \/b\.js/);
  });
  it('holds /open/ to its own limit, not the articles\'', () => {
    const f = findBudgetFailures({ shell: [], pages: { '/open/': ['/shared/site.js', '/shared/ui.js', '/b.js'] }, toolPages: new Set(), sizes, budgets: { ...budgets, shared, open: 499 } });
    expect(f[0]).toMatch(/^\/open\/: .*budget 499/);
  });
  it('counts ui.js on an article, which has no island to need it', () => {
    const f = findBudgetFailures({ shell: [], pages: { '/guide/': ['/shared/site.js', '/shared/ui.js', '/b.js'] }, toolPages: new Set(), sizes, budgets: { ...budgets, shared } });
    expect(f[0]).toMatch(/^\/guide\/: .* 1200 .*heaviest asset \/shared\/ui\.js/);
  });
  it('still counts shared files in a tool page', () => {
    const f = findBudgetFailures({ shell: [], pages: { '/x/': ['/shared/site.js', '/b.js'] }, toolPages: new Set(['/x/']), sizes, budgets: { ...budgets, shared } });
    expect(f[0]).toContain('1100');
  });
  it('fails when a limit names a file no page loads, so a rename cannot switch it off', () => {
    expect(run({ shared: { ...shared, '/renamed.js': 9 } })[0]).toContain('/renamed.js');
  });
  it('refuses a build whose scripts carry no chunk id', () => {
    expect(findUnstampedShared(shared, () => 'code')[0]).toContain('/shared/site.js');
    expect(findUnstampedShared(shared, () => 'code\n//# chunkId=1-2')).toEqual([]);
  });
});

describe('findForeignIslands', () => {
  const islands = { '/alpha/': ['/PdfAlpha.1.js'], '/beta/': ['/PdfBeta.2.js'] };
  it('names both pages and the asset when a closure carries another page island', () => {
    const f = findForeignIslands({ pages: { '/alpha/': ['/alpha/', '/PdfAlpha.1.js', '/PdfBeta.2.js'], '/beta/': ['/PdfBeta.2.js'] }, islands, sizes });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('/alpha/');
    expect(f[0]).toContain('/beta/');
    expect(f[0]).toContain('/PdfBeta.2.js');
    expect(f[0]).toContain('400');
  });
  it('lets pages that share an island share its chunk', () => {
    const f = findForeignIslands({ pages: { '/alpha/': ['/PdfAlpha.1.js'], '/he/alpha/': ['/PdfAlpha.1.js'] }, islands: { '/alpha/': ['/PdfAlpha.1.js'], '/he/alpha/': ['/PdfAlpha.1.js'] }, sizes });
    expect(f).toEqual([]);
  });
});

describe('checkPrecache', () => {
  it('passes a clean fixture', () => {
    const r = checkPrecache({ shell: ['/shell.js'], pages: { '/alpha/': ['/PdfAlpha.1.js'], '/beta/': ['/PdfBeta.2.js'] }, islands: { '/alpha/': ['/PdfAlpha.1.js'], '/beta/': ['/PdfBeta.2.js'] }, sizes, budgets });
    expect(r).toEqual([]);
  });
});

describe('findMissingFiles', () => {
  it('names the page and the URL when a closure lists a file dist/ does not hold', () => {
    const f = findMissingFiles({ shell: ['/shell.js'], pages: { '/x/': ['/a.js', '/gone.webp'] }, sizes });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('/x/');
    expect(f[0]).toContain('/gone.webp');
  });
  it('names the shell for a missing shell file and passes a complete fixture', () => {
    expect(findMissingFiles({ shell: ['/nope.js'], pages: {}, sizes })[0]).toContain('shell');
    expect(findMissingFiles({ shell: ['/shell.js'], pages: { '/x/': ['/a.js'] }, sizes })).toEqual([]);
  });
});

describe('findUnhandledAssets', () => {
  it('names a dist/_astro file whose extension the closure walker does not handle', () => {
    const f = findUnhandledAssets(['_astro/a.js', '_astro/b.mjs', '_astro/c.css', '_astro/d.wasm', '_astro/e.webp', '_astro/f.svg', '_astro/g.woff2']);
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('_astro/g.woff2');
  });
});

describe('installUrls', () => {
  it('is every URL some page could install: the shell plus every page list, each URL once', () => {
    expect(installUrls({ shell: ['/shell.js', '/a.js'], pages: { '/x/': ['/a.js', '/b.js'], '/y/': ['/b.js', '/PdfAlpha.1.js'] } }).sort())
      .toEqual(['/PdfAlpha.1.js', '/a.js', '/b.js', '/shell.js']);
  });
});

describe('install budget (MEM-35: the largest single-page install)', () => {
  it('installPaths is / plus the page closure, each URL once', () => {
    expect(installPaths({ '/x/': ['/x/', '/a.js', '/x/'] }, '/x/')).toEqual(['/', '/x/', '/a.js']);
    expect(installPaths({}, '/gone/')).toEqual(['/']);
  });
  // MEM-40 replaces "installPaths always carries the whole closure of /, the offline fallback".
  it('installPaths holds the / document, and the closure of / only for the page /', () => {
    expect(installPaths({ '/': ['/', '/h.css'], '/x/': ['/x/', '/a.js'] }, '/x/')).toEqual(['/', '/x/', '/a.js']);
    expect(installPaths({ '/': ['/', '/h.css'] }, '/gone/')).toEqual(['/']);
    expect(installPaths({ '/': ['/', '/h.css'] }, '/')).toEqual(['/', '/h.css']);
  });
  it('largestPageInstall names the heaviest page, counting a shared file in each', () => {
    expect(largestPageInstall({ pages: { '/x/': ['/a.js'], '/y/': ['/a.js', '/b.js'] }, sizes })).toEqual({ page: '/y/', bytes: 1100 });
    expect(largestPageInstall({ pages: {}, sizes })).toBeNull();
  });
  it('names the page, its bytes and the budget when one page install is over', () => {
    const f = checkPrecache({ shell: ['/shell.js'], pages: { '/x/': ['/a.js'], '/y/': ['/a.js', '/b.js'] }, islands: {}, sizes, budgets: { ...budgets, other: 5000, install: 1000 } });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('install');
    expect(f[0]).toContain('/y/');
    expect(f[0]).toContain('1100');
    expect(f[0]).toContain('1000');
  });
  it('does not add pages together: two pages that fit alone pass', () => {
    expect(checkPrecache({ shell: ['/shell.js'], pages: { '/x/': ['/a.js'], '/y/': ['/b.js'] }, islands: {}, sizes, budgets: { ...budgets, install: 700 } })).toEqual([]);
  });
});

describe('home budget', () => {
  it('holds / and a localized home to home, and any other page to other', () => {
    const b = { ...budgets, home: 1500, other: 500 };
    const pages = { '/': ['/a.js', '/b.js'], '/he/': ['/a.js', '/b.js'], '/article/': ['/a.js'] };
    const f = findBudgetFailures({ shell: [], pages, toolPages: new Set(), sizes, budgets: b });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('/article/');
  });
});

describe('findOrphanedAssets', () => {
  const pages = { '/x/': ['/_astro/a.AAAA.js'] };
  it('names a script, style or wasm file in dist/_astro that no list of the install carries', () => {
    const f = findOrphanedAssets({ astroFiles: ['_astro/a.AAAA.js', '_astro/lost.BBBB.js', '_astro/lost.CCCC.css', '_astro/lost.DDDD.wasm', '_astro/lost.EEEE.mjs', '_astro/pic.FFFF.webp'], shell: [], pages });
    expect(f).toHaveLength(4);
    expect(f[0]).toContain('_astro/lost.BBBB.js');
    expect(f.join('\n')).not.toContain('pic.FFFF.webp');
  });
  it('counts the shell as part of the install', () => {
    expect(findOrphanedAssets({ astroFiles: ['_astro/a.AAAA.js'], shell: ['/_astro/a.AAAA.js'], pages: {} })).toEqual([]);
  });
  it('lets a known orphan through by name stem, whatever its hash, and says why in the allowlist', () => {
    expect(findOrphanedAssets({ astroFiles: ['_astro/PageWorkspace.NEWHASH.css'], shell: [], pages })).toEqual([]);
    expect(findOrphanedAssets({ astroFiles: ['_astro/PageWorkspace.NEWHASH.js'], shell: [], pages })).toHaveLength(1);
    for (const reason of Object.values(KNOWN_ORPHANS)) expect(reason.length).toBeGreaterThan(10);
  });
});

describe('findMissingIslands', () => {
  it('names a tool page whose closure lacks its own island entry chunk', () => {
    const f = findMissingIslands({ pages: { '/alpha/': ['/alpha/', '/a.js'], '/beta/': ['/PdfBeta.2.js'] }, islands: { '/alpha/': ['/PdfAlpha.1.js'], '/beta/': ['/PdfBeta.2.js'] } });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('/alpha/');
    expect(f[0]).toContain('/PdfAlpha.1.js');
  });
  it('ignores pages with no tool island', () => {
    expect(findMissingIslands({ pages: { '/article/': [] }, islands: { '/article/': [] } })).toEqual([]);
  });
});

describe('checkPrecache coverage', () => {
  it('runs both coverage rules', () => {
    const r = checkPrecache({ shell: [], pages: { '/alpha/': ['/a.js'] }, islands: { '/alpha/': ['/PdfAlpha.1.js'] }, sizes, budgets, astroFiles: ['_astro/orphan.AAAA.js'] });
    expect(r.some((m) => m.includes('_astro/orphan.AAAA.js'))).toBe(true);
    expect(r.some((m) => m.includes('/PdfAlpha.1.js'))).toBe(true);
  });
});

describe('manifestIdentityProblems (MEM-22)', () => {
  const bytes = { '/a/': '<html>a</html>', '/b/': '<html>b</html>', '/icons/i.png': 'png', '/_astro/x.js': 'x', '/_astro/y.js': 'y' };
  const readPage = (url) => bytes[url];
  const workerSource = 'const b=`0123456789ab`;const c=`pdkef-c3-0123456789ab`;';
  const clean = {
    build: '0123456789ab',
    shell: ['/icons/i.png', '/_astro/x.js'],
    pages: { '/a/': ['/a/', '/_astro/y.js'], '/b/': ['/b/', '/icons/i.png'] },
    hashes: { '/a/': pageHash(bytes['/a/']), '/b/': pageHash(bytes['/b/']), '/icons/i.png': pageHash(bytes['/icons/i.png']) },
    codeChecks: Object.fromEntries(['/_astro/x.js', '/_astro/y.js'].map((u) => [u, `${pageHash(bytes[u])}:${Buffer.byteLength(bytes[u])}`])),
  };
  it('passes a manifest whose build is in the worker and whose hashes match', () => {
    expect(manifestIdentityProblems(clean, { readPage, workerSource })).toEqual([]);
  });
  it('wants the build id twice in the worker, as BUILD_ID and as CACHE_VERSION', () => {
    const f = manifestIdentityProblems(clean, { readPage, workerSource: 'const BUILD_ID=`0123456789ab`;' });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('twice');
  });
  it('names a missing build', () => {
    const { build, ...rest } = clean;
    expect(manifestIdentityProblems(rest, { readPage, workerSource })[0]).toContain('build');
  });
  it('names a build the worker does not carry', () => {
    expect(manifestIdentityProblems({ ...clean, build: 'ffffffffffff' }, { readPage, workerSource })[0]).toContain('ffffffffffff');
  });
  it('names a page missing from hashes', () => {
    const { '/b/': _b, ...hashes } = clean.hashes;
    expect(manifestIdentityProblems({ ...clean, hashes }, { readPage, workerSource }).join('\n')).toContain('/b/');
  });
  it('names a non-page unhashed URL missing from hashes', () => {
    const { '/icons/i.png': _i, ...hashes } = clean.hashes;
    expect(manifestIdentityProblems({ ...clean, hashes }, { readPage, workerSource }).join('\n')).toContain('/icons/i.png');
  });
  it('names a /_astro/ URL listed in hashes', () => {
    const f = manifestIdentityProblems({ ...clean, hashes: { ...clean.hashes, '/_astro/x.js': 'abc' } }, { readPage, workerSource });
    expect(f.join('\n')).toContain('/_astro/x.js');
  });
  it('names a URL in hashes that is not in the precache set', () => {
    const f = manifestIdentityProblems({ ...clean, hashes: { ...clean.hashes, '/c/': 'x' } }, { readPage, workerSource });
    expect(f.join('\n')).toContain('/c/');
  });
  it('names a dist font that is not precached and has no hash', () => {
    const distFonts = ['/fonts/Pack.ttf'];
    const f = manifestIdentityProblems(clean, { readPage, workerSource, distFonts });
    expect(f.join('\n')).toContain('/fonts/Pack.ttf');
  });
  it('passes a dist font listed with matching bytes', () => {
    const distFonts = ['/fonts/Pack.ttf'];
    const read = (u) => (u === '/fonts/Pack.ttf' ? 'ttf' : bytes[u]);
    const m = { ...clean, hashes: { ...clean.hashes, '/fonts/Pack.ttf': pageHash('ttf') } };
    expect(manifestIdentityProblems(m, { readPage: read, workerSource, distFonts })).toEqual([]);
  });
  it('names a file whose bytes no longer hash to the recorded value', () => {
    const f = manifestIdentityProblems(clean, { readPage: (u) => (u === '/icons/i.png' ? 'changed' : bytes[u]), workerSource });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('/icons/i.png');
  });
});

describe('manifestIdentityProblems codeChecks (PDK-146)', () => {
  const js = { '/_astro/x.js': 'export const x=1', '/_astro/y.js': 'export const y=2' };
  const readPage = (u) => js[u] ?? '<html></html>';
  const workerSource = 'const b=`0123456789ab`;const c=`pdkef-c3-0123456789ab`;';
  const check = (url) => `${pageHash(js[url])}:${Buffer.byteLength(js[url])}`;
  const base = { build: '0123456789ab', shell: ['/_astro/x.js'], pages: { '/a/': ['/a/', '/_astro/y.js'] }, hashes: { '/a/': pageHash('<html></html>') } };
  const codeChecks = { '/_astro/x.js': check('/_astro/x.js'), '/_astro/y.js': check('/_astro/y.js') };
  it('passes when every /_astro/ file matches its entry', () => {
    expect(manifestIdentityProblems({ ...base, codeChecks }, { readPage, workerSource })).toEqual([]);
  });
  it('names a /_astro/ file whose bytes changed after the manifest was written', () => {
    const f = manifestIdentityProblems({ ...base, codeChecks }, { readPage: (u) => (u === '/_astro/y.js' ? 'export const y=3' : readPage(u)), workerSource });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('/_astro/y.js');
  });
  it('names a size mismatch even when the hash part is right', () => {
    const f = manifestIdentityProblems({ ...base, codeChecks: { ...codeChecks, '/_astro/x.js': `${pageHash(js['/_astro/x.js'])}:1` } }, { readPage, workerSource });
    expect(f.join('\n')).toContain('/_astro/x.js');
  });
  it('names a precached /_astro/ file missing from codeChecks', () => {
    const { '/_astro/y.js': _y, ...rest } = codeChecks;
    expect(manifestIdentityProblems({ ...base, codeChecks: rest }, { readPage, workerSource }).join('\n')).toContain('/_astro/y.js');
  });
  it('reports a manifest with no codeChecks at all', () => {
    const f = manifestIdentityProblems(base, { readPage, workerSource });
    expect(f.join('\n')).toContain('codeChecks');
  });
  it('names a codeChecks entry that is not a precached /_astro/ file', () => {
    const f = manifestIdentityProblems({ ...base, codeChecks: { ...codeChecks, '/a/': 'abc:1' } }, { readPage, workerSource });
    expect(f.join('\n')).toContain('/a/');
  });
});

describe('distFontUrls (MEM-22)', () => {
  it('lists every file in dist/fonts, whatever its name', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fonts-'));
    fs.mkdirSync(path.join(dir, 'fonts'));
    for (const f of ['Heebo-Regular.ttf', 'Foo.subset.ttf', 'Bar_Baz.woff2']) fs.writeFileSync(path.join(dir, 'fonts', f), 'x');
    expect(distFontUrls(dir).sort()).toEqual(['/fonts/Bar_Baz.woff2', '/fonts/Foo.subset.ttf', '/fonts/Heebo-Regular.ttf']);
  });
  it('lists nothing when dist/ has no fonts folder', () => {
    expect(distFontUrls(fs.mkdtempSync(path.join(os.tmpdir(), 'nofonts-')))).toEqual([]);
  });
});

describe('repo-only files in dist/', () => {
  it('fails the check on a project.json that public/ copied into dist/', () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'precache-repo-only-'));
    fs.mkdirSync(path.join(dist, 'fonts'));
    fs.writeFileSync(path.join(dist, 'fonts', 'project.json'), '{}');
    expect(repoOnlyProblems(dist)).toEqual(['fonts/project.json: repo config shipped in dist/ (an Nx project.json inside public/ is copied verbatim and served; run scripts/repoOnlyFiles.mjs or move it)']);
  });
});

describe('brotliSizes', () => {
  const readBytes = (url) => Buffer.from(url);
  const compressWith = (calls) => (buf) => {
    calls.push(buf.toString());
    return 7;
  };

  it('uses the cached size of a hashed /_astro/ URL without compressing it', () => {
    const calls = [];
    const { sizes } = brotliSizes(['/_astro/a.1.js'], { readBytes, compress: compressWith(calls), cache: { key: 'k', sizes: { '/_astro/a.1.js': 99 } }, key: 'k' });
    expect(sizes['/_astro/a.1.js']).toBe(99);
    expect(calls).toEqual([]);
  });

  it('compresses and records a hashed URL that is not cached yet', () => {
    const calls = [];
    const { sizes, cache } = brotliSizes(['/_astro/b.2.js'], { readBytes, compress: compressWith(calls), cache: null, key: 'k' });
    expect(sizes['/_astro/b.2.js']).toBe(7);
    expect(cache).toEqual({ key: 'k', sizes: { '/_astro/b.2.js': 7 } });
  });

  it('never reads or writes the cache for a URL with no content hash', () => {
    const calls = [];
    const { sizes, cache } = brotliSizes(['/', '/merge/'], { readBytes, compress: compressWith(calls), cache: { key: 'k', sizes: { '/': 99, '/merge/': 99 } }, key: 'k' });
    expect(sizes).toEqual({ '/': 7, '/merge/': 7 });
    expect(calls).toEqual(['/', '/merge/']);
    expect(cache.sizes).toEqual({});
  });

  it('ignores a cache whose key differs', () => {
    const calls = [];
    const { sizes } = brotliSizes(['/_astro/a.1.js'], { readBytes, compress: compressWith(calls), cache: { key: 'old', sizes: { '/_astro/a.1.js': 99 } }, key: 'new' });
    expect(sizes['/_astro/a.1.js']).toBe(7);
    expect(calls).toEqual(['/_astro/a.1.js']);
  });

  it('prunes entries for URLs not in the run', () => {
    const { cache } = brotliSizes(['/_astro/a.1.js'], { readBytes, compress: compressWith([]), cache: { key: 'k', sizes: { '/_astro/a.1.js': 99, '/_astro/gone.js': 5 } }, key: 'k' });
    expect(cache.sizes).toEqual({ '/_astro/a.1.js': 99 });
  });

  const H = pageHash(Buffer.from('/merge/'));
  const H2 = pageHash(Buffer.from('other bytes'));

  it('reuses the cached size of a page whose manifest hash matches', () => {
    const calls = [];
    const { sizes, cache } = brotliSizes(['/merge/'], { readBytes, compress: compressWith(calls), cache: { key: 'k', sizes: { [`/merge/#${H}`]: 99 } }, key: 'k', hashes: { '/merge/': H } });
    expect(sizes['/merge/']).toBe(99);
    expect(calls).toEqual([]);
    expect(cache.sizes).toEqual({ [`/merge/#${H}`]: 99 });
  });

  it('caches a page whose bytes match its manifest hash', () => {
    const { cache } = brotliSizes(['/merge/'], { readBytes, compress: compressWith([]), cache: null, key: 'k', hashes: { '/merge/': H } });
    expect(cache.sizes).toEqual({ [`/merge/#${H}`]: 7 });
  });

  it('measures but never caches a page whose bytes do not match its manifest hash', () => {
    const calls = [];
    const { sizes, cache } = brotliSizes(['/merge/'], { readBytes, compress: compressWith(calls), cache: { key: 'k', sizes: {} }, key: 'k', hashes: { '/merge/': H2 } });
    expect(sizes['/merge/']).toBe(7);
    expect(calls).toEqual(['/merge/']);
    expect(cache.sizes).toEqual({});
  });

  it('recompresses a page whose manifest hash changed and drops the old entry', () => {
    const calls = [];
    const { sizes, cache } = brotliSizes(['/merge/'], { readBytes, compress: compressWith(calls), cache: { key: 'k', sizes: { [`/merge/#${H2}`]: 99 } }, key: 'k', hashes: { '/merge/': H } });
    expect(sizes['/merge/']).toBe(7);
    expect(calls).toEqual(['/merge/']);
    expect(cache.sizes).toEqual({ [`/merge/#${H}`]: 7 });
  });

  it('always compresses a page with no manifest hash and never writes it', () => {
    const calls = [];
    const { cache } = brotliSizes(['/sw.js'], { readBytes, compress: compressWith(calls), cache: { key: 'k', sizes: { [`/sw.js#${H}`]: 99 } }, key: 'k', hashes: { '/merge/': H } });
    expect(calls).toEqual(['/sw.js']);
    expect(cache.sizes).toEqual({});
  });

  it('treats a malformed cache or cached size as absent', () => {
    for (const bad of [{ key: 'k', sizes: null }, { key: 'k', sizes: 'x' }, { key: 'k', sizes: { '/_astro/a.1.js': 'big' } }, { key: 'k', sizes: { '/_astro/a.1.js': -1 } }, { key: 'k', sizes: { '/_astro/a.1.js': NaN } }, 'junk']) {
      const { sizes } = brotliSizes(['/_astro/a.1.js'], { readBytes, compress: compressWith([]), cache: bad, key: 'k' });
      expect(sizes['/_astro/a.1.js']).toBe(7);
    }
  });

  it('measures a URL listed twice once', () => {
    const calls = [];
    brotliSizes(['/_astro/a.1.js', '/_astro/a.1.js'], { readBytes, compress: compressWith(calls), cache: null, key: 'k' });
    expect(calls).toHaveLength(1);
  });

  it('skips a URL with no file', () => {
    const { sizes } = brotliSizes(['/x.js'], { readBytes: () => null, compress: compressWith([]), cache: null, key: 'k' });
    expect(sizes).toEqual({});
  });
});

describe('MEM-25: stable-name folders', () => {
  it('recognises a tool island under /site/ and still under /_astro/', () => {
    expect(TOOL_ISLAND.test('/site/PdfSignTool.js')).toBe(true);
    expect(TOOL_ISLAND.test('/_astro/PdfSignTool.AbC-1.js')).toBe(true);
    expect(TOOL_ISLAND.test('/site/client.js')).toBe(false);
    expect(TOOL_ISLAND.test('/shared/PdfSignTool.js')).toBe(false);
  });
  it('MEM-37: leaves a kept entry stub out of the orphans, and still names a real file beside it', () => {
    const f = findOrphanedAssets({ astroFiles: ['site/stub.js', 'site/lost.js'], shell: [], pages: {}, isKeptStub: (file) => file === 'site/stub.js' });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('site/lost.js');
  });
  it('names an orphan in dist/site and dist/shared like one in dist/_astro', () => {
    const f = findOrphanedAssets({ astroFiles: ['site/a.js', 'site/lost.js', 'shared/openPdfDoc.js', 'shared/lost.js'], shell: ['/site/a.js'], pages: { '/x/': ['/shared/openPdfDoc.js'] } });
    expect(f).toHaveLength(2);
    expect(f[0]).toContain('site/lost.js');
    expect(f[1]).toContain('shared/lost.js');
  });
});

describe('MEM-41: kept stubs are named by dist/kept-stubs.json', () => {
  const withDist = (files) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-stubs-'));
    for (const [name, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      fs.writeFileSync(path.join(dir, name), text);
    }
    return dir;
  };
  it('reads the list as a set of dist-relative paths', () => {
    const r = readKeptStubs(withDist({ 'kept-stubs.json': '["site/a.js","site/b.js"]', 'site/a.js': 'import"../shared/x.js";', 'site/b.js': 'export{t as default}from"../shared/x.js";' }));
    expect(r.problems).toEqual([]);
    expect([...r.kept]).toEqual(['site/a.js', 'site/b.js']);
  });
  it('fails, rather than reading an empty list, when the file is missing, unparseable or not a list of strings', () => {
    for (const text of [undefined, '{oops', '{"a":1}', '[1,2]']) {
      const r = readKeptStubs(withDist(text === undefined ? {} : { 'kept-stubs.json': text }));
      expect(r.problems).toHaveLength(1);
      expect(r.problems[0]).toContain('kept-stubs.json');
      expect(r.kept.size).toBe(0);
    }
  });
  it('names a listed file that is gone, or that is real code now', () => {
    const r = readKeptStubs(withDist({ 'kept-stubs.json': '["site/gone.js","site/real.js"]', 'site/real.js': 'console.log(1);' }));
    expect(r.problems).toHaveLength(2);
    expect(r.problems.join()).toContain('site/gone.js');
    expect(r.problems.join()).toContain('site/real.js');
  });
  it('a stub that is not on the list is an orphan, even if it is a one-line import', () => {
    const kept = new Set(['site/named.js']);
    const f = findOrphanedAssets({ astroFiles: ['site/named.js', 'site/dead.js'], shell: [], pages: {}, isKeptStub: (file) => kept.has(file) });
    expect(f).toHaveLength(1);
    expect(f[0]).toContain('site/dead.js');
  });
});
