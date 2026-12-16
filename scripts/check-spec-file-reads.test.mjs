import { describe, expect, it } from 'vitest';
import { readTargetsOf, coverageOf, e2eCovers, affectedFrom, classifySpecs, treeWalkSignals, uncoveredWalkers, WALK_EXEMPT } from './check-spec-file-reads.mjs';

/* QUAL-41: pins the scanner (readTargetsOf) and the verdict (coverageOf) with synthetic spec text and
   injected oracles, so no nx or git call runs here. */

const TRACKED = new Set([
  'public/sw.js',
  'public/images/redaction-guide/sample.pdf',
  'src/x.txt',
  'src/lib/helper.ts',
  'src/lib/__fixtures__/a.json',
]);
const resolveExisting = (rel) => {
  if (TRACKED.has(rel)) return rel;
  const dir = rel.replace(/\/$/, '');
  return [...TRACKED].some((f) => f.startsWith(`${dir}/`)) ? `${dir}/` : null;
};
const scan = (text, spec = 'src/lib/a.test.ts') => readTargetsOf({ spec, text, resolveExisting });

describe('readTargetsOf', () => {
  it('resolves new URL(rel, import.meta.url) against the spec directory', () => {
    const r = scan("const t = readFileSync(new URL('../x.txt', import.meta.url), 'utf8');");
    expect(r.targets).toEqual(['src/x.txt']);
    expect(r.unresolved).toBe(0);
  });

  it('resolves join(ROOT, ...) with a ROOT constant assigned in the file', () => {
    const r = scan("const ROOT = resolve(__dirname, '../..');\nconst s = readFileSync(join(ROOT, 'public', 'sw.js'));");
    expect(r.targets).toEqual(['public/sw.js']);
  });

  it('resolves cwd-relative literals and process.cwd()', () => {
    const r = scan("readFileSync('public/sw.js'); existsSync(path.join(process.cwd(), 'src', 'x.txt'));");
    expect(r.targets).toEqual(['public/sw.js', 'src/x.txt']);
  });

  it('returns a directory target as a prefix and handles setInputFiles', () => {
    const r = scan("readdirSync(join(__dirname, '__fixtures__'));\nawait input.setInputFiles('public/images/redaction-guide/sample.pdf');");
    expect(r.targets).toEqual(['public/images/redaction-guide/sample.pdf', 'src/lib/__fixtures__/']);
  });

  it('treats a folder URL used only as a base for other paths as an anchor, not a read of the folder', () => {
    const text = "const base = fileURLToPath(new URL('.', import.meta.url));\nreadFileSync(join(base, '..', 'x.txt'));";
    expect(scan(text).targets).toEqual(['src/x.txt']);
  });

  it('still reads the folder when the URL variable is itself passed to a directory read', () => {
    const text = "const dir = fileURLToPath(new URL('.', import.meta.url));\nreaddirSync(dir);";
    expect(scan(text).targets).toEqual(['src/lib/']);
  });

  it('counts a dynamic read as unresolved and never as a target', () => {
    const r = scan('const t = readFileSync(somePath, "utf8");');
    expect(r.targets).toEqual([]);
    expect(r.unresolved).toBe(1);
  });

  it('drops a target the spec also imports, and the spec itself', () => {
    const text = "import { h } from './helper';\nreadFileSync(join(__dirname, 'helper.ts'));\nreadFileSync(join(__dirname, 'a.test.ts'));";
    const r = readTargetsOf({ spec: 'src/lib/a.test.ts', text, resolveExisting: (rel) => (rel === 'src/lib/a.test.ts' ? rel : resolveExisting(rel)) });
    expect(r.targets).toEqual([]);
  });

  it('ignores paths that do not exist in the tree', () => {
    expect(scan("readFileSync(join(__dirname, 'nope.txt'))").targets).toEqual([]);
  });
});

const unit = (spec, target) => ({ spec, target, kind: 'unit' });
const e2e = (spec, target) => ({ spec, target, kind: 'e2e' });
const never = () => ({ all: false, seeds: [], reasons: [] });
const noDocs = () => false;

describe('coverageOf', () => {
  it('fails a unit spec whose read target no rule selects, and lists the pair', () => {
    const r = coverageOf({ pairs: [unit('src/a.test.ts', 'public/sw.js')], selectUnit: never, deriveE2e: null, isDocs: noDocs });
    expect(r.filter((x) => !x.covered).map((x) => [x.spec, x.target, x.kind])).toEqual([['src/a.test.ts', 'public/sw.js', 'unit']]);
  });

  it('passes once seeds include the spec, or the verdict is all', () => {
    const seeded = () => ({ all: false, seeds: ['public/sw.js', 'src/a.test.ts'], reasons: [] });
    const wide = () => ({ all: true, seeds: [], reasons: [] });
    for (const selectUnit of [seeded, wide]) {
      const r = coverageOf({ pairs: [unit('src/a.test.ts', 'public/sw.js')], selectUnit, deriveE2e: null, isDocs: noDocs });
      expect(r[0].covered).toBe(true);
    }
  });

  it('covers e2e pairs by everything or by a directory prefix, and fails otherwise', () => {
    const deriveE2e = (target) => {
      if (target === 'a') return { everything: true, e2e_paths: '' };
      if (target === 'b') return { everything: false, e2e_paths: 'e2e/other/ src/tools/sign/e2e/' };
      return { everything: false, e2e_paths: 'e2e/other/' };
    };
    const spec = 'src/tools/sign/e2e/x.spec.js';
    const r = coverageOf({ pairs: [e2e(spec, 'a'), e2e(spec, 'b'), e2e(spec, 'c')], selectUnit: never, deriveE2e, isDocs: noDocs });
    expect(r.map((x) => x.covered)).toEqual([true, true, false]);
  });

  it('flags a docs-only target without failing it: CI skips every test on a docs-only push by design', () => {
    const r = coverageOf({ pairs: [unit('src/a.test.ts', 'docs/x.md')], selectUnit: () => ({ all: false, seeds: [], reasons: [] }), deriveE2e: null, isDocs: (f) => f.startsWith('docs/') });
    expect(r[0].covered).toBe(true);
    expect(r[0].docsOnly).toBe(true);
    expect(r[0].reason).toMatch(/docs/);
  });
});

describe('coverageOf, directory targets (a read of a whole folder)', () => {
  // Without expanding, the folder path itself is no changed file: ci mode answers all=true and the guard passes vacuously.
  const folder = (selectUnit) => coverageOf({ pairs: [unit('src/a.test.ts', 'api/')], selectUnit, deriveE2e: null, isDocs: noDocs, filesUnder: () => ['api/report.ts', 'api/other.ts'] });
  const seedsOwnFile = (files) => ({ all: false, seeds: files.map((f) => f.path), reasons: [] });

  it('fails when a file inside the folder does not select the spec, and names that file', () => {
    const r = folder(seedsOwnFile);
    expect(r[0].covered).toBe(false);
    expect(r[0].reason).toContain('api/report.ts');
  });

  it('passes when every file inside selects the spec', () => {
    const r = folder((files) => ({ all: false, seeds: [...files.map((f) => f.path), 'src/a.test.ts'], reasons: [] }));
    expect(r[0].covered).toBe(true);
  });

  it('fails a folder with no tracked file, which it cannot judge', () => {
    const r = coverageOf({ pairs: [unit('src/a.test.ts', 'api/')], selectUnit: seedsOwnFile, deriveE2e: null, isDocs: noDocs, filesUnder: () => [] });
    expect(r[0].covered).toBe(false);
  });
});

describe('e2eCovers', () => {
  it('matches exact files and directory prefixes only', () => {
    expect(e2eCovers({ everything: false, e2e_paths: 'e2e/a.spec.js e2e/sub/' }, 'e2e/a.spec.js')).toBe(true);
    expect(e2eCovers({ everything: false, e2e_paths: 'e2e/a.spec.js e2e/sub/' }, 'e2e/sub/b.spec.js')).toBe(true);
    expect(e2eCovers({ everything: false, e2e_paths: 'e2e/a.spec.js' }, 'e2e/a.spec.jsx')).toBe(false);
  });

  it('selects the export-guards specs by export_guards and the font guards by fonts, not by e2e_paths', () => {
    const none = { everything: false, e2e_paths: '', export_guards: false, fonts: false };
    expect(e2eCovers({ ...none, export_guards: true }, 'e2e/export/export-render-guard.spec.js')).toBe(true);
    expect(e2eCovers(none, 'e2e/export/export-render-guard.spec.js')).toBe(false);
    expect(e2eCovers({ ...none, export_guards: true }, 'e2e/home/a.spec.js')).toBe(false);
    expect(e2eCovers({ ...none, fonts: true }, 'e2e/sign/gurmukhi-tiro-shaping-guard.spec.js')).toBe(true);
    expect(e2eCovers({ ...none, fonts: true }, 'e2e/sign/some-parity.spec.js')).toBe(true);
    expect(e2eCovers(none, 'e2e/sign/gurmukhi-tiro-shaping-guard.spec.js')).toBe(false);
  });
});

describe('affectedFrom', () => {
  it('is the project plus its transitive dependents', () => {
    const deps = { site: [{ target: 'lib' }], tool: [{ target: 'lib' }], lib: [{ target: 'data' }], other: [] };
    expect(affectedFrom('data', deps).sort()).toEqual(['data', 'lib', 'site', 'tool']);
  });
});

describe('classifySpecs', () => {
  it("leaves out this guard's own test, whose fixture text names files it never reads", () => {
    const { unit } = classifySpecs(['scripts/check-spec-file-reads.test.mjs', 'scripts/other.test.mjs']);
    expect(unit).toEqual(['scripts/other.test.mjs']);
  });
});

// 2026-12-16: pdfPrimitives.test.js walks src/ through a `walk(dir)` helper, so its readdirSync(dir) never
// resolved and no pair was checked; a drafts change broke it with nothing selecting it. A test that
// enumerates files at run time must be named in a WIDEN_RULES row (or exempted with a reason).
const WALK_HELPER = `const srcRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) walk(path.join(dir, entry.name), out);
  }
  return out;
}
walk(srcRoot);`;

describe('treeWalkSignals', () => {
  it('flags a directory listing whose path is only known at run time (a recursive walk helper)', () => {
    expect(treeWalkSignals({ spec: 'src/lib/pdf/a.test.js', text: WALK_HELPER })).toEqual(['directory walk']);
  });

  it('flags git ls-files, glob calls, import.meta.glob and the repo file-enumerating helpers', () => {
    expect(treeWalkSignals({ spec: 'src/a.test.js', text: "execFileSync('git', ['ls-files', 'src'])" })).toEqual(['git ls-files']);
    expect(treeWalkSignals({ spec: 'src/a.test.js', text: "globSync(['src/**/*.ts'])" })).toEqual(['glob']);
    expect(treeWalkSignals({ spec: 'src/a.test.ts', text: "import.meta.glob('/src/tools/*/**/*.ts', { query: '?raw' })" })).toEqual(['import.meta.glob']);
    expect(treeWalkSignals({ spec: 'scripts/a.test.mjs', text: 'collectSourceFiles(SRC)' })).toEqual(['file-enumerating helper']);
  });

  it('catches the other spellings: a shell-string ls-files, glob.sync, fast-glob, opendir', () => {
    expect(treeWalkSignals({ spec: 'src/a.test.js', text: "execSync('git ls-files src')" })).toEqual(['git ls-files']);
    expect(treeWalkSignals({ spec: 'src/a.test.js', text: "glob.sync('src/**/*.ts')" })).toEqual(['glob']);
    expect(treeWalkSignals({ spec: 'src/a.test.js', text: "fg.sync(['src/**'])" })).toEqual(['glob']);
    expect(treeWalkSignals({ spec: 'src/a.test.js', text: "await fastGlob('src/**')" })).toEqual(['glob']);
    expect(treeWalkSignals({ spec: 'src/a.test.js', text: 'const walk = (dir) => fs.opendirSync(dir);' })).toEqual(['directory walk']);
  });

  it('leaves a listing of one fixed folder to the pair check, and plain file reads alone', () => {
    expect(treeWalkSignals({ spec: 'src/a.test.js', text: "readdirSync(join(ROOT, 'patches'))" })).toEqual([]);
    expect(treeWalkSignals({ spec: 'src/a.test.js', text: "readFileSync(join(ROOT, 'public/sw.js'), 'utf8')" })).toEqual([]);
  });
});

describe('uncoveredWalkers', () => {
  const specs = [{ spec: 'src/lib/pdf/a.test.js', text: WALK_HELPER }];

  it('fails a walking spec that no WIDEN_RULES row names, with what gave it away', () => {
    expect(uncoveredWalkers({ specs, named: new Set(), exempt: {} })).toEqual([{ spec: 'src/lib/pdf/a.test.js', signals: ['directory walk'] }]);
  });

  it('passes it once a row names it, or an exemption gives a reason', () => {
    expect(uncoveredWalkers({ specs, named: new Set(['src/lib/pdf/a.test.js']), exempt: {} })).toEqual([]);
    expect(uncoveredWalkers({ specs, named: new Set(), exempt: { 'src/lib/pdf/a.test.js': 'walks a temp tree' } })).toEqual([]);
  });

  it('every exemption carries a reason', () => {
    for (const [spec, reason] of Object.entries(WALK_EXEMPT)) expect(reason.length, spec).toBeGreaterThan(20);
  });
});
