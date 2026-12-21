import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { raisesSince, oxlintAllowSections, main } from './check-ratchet-raises.mjs';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'check-ratchet-raises.mjs');
const dirs = [];

afterAll(() => {
  while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true });
});

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// A throwaway repo whose main branch holds scripts/ratchet-limits.json; each value is one commit.
function repoWithLimits(values) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ratchet-raises-'));
  dirs.push(cwd);
  git(cwd, 'init', '-b', 'main');
  git(cwd, 'config', 'user.name', 'Test');
  git(cwd, 'config', 'user.email', 'test@example.com');
  fs.mkdirSync(path.join(cwd, 'scripts'));
  const commits = values.map((value, n) => {
    if (value === null) fs.writeFileSync(path.join(cwd, 'README.md'), `${n}\n`);
    else fs.writeFileSync(path.join(cwd, 'scripts', 'ratchet-limits.json'), `${JSON.stringify({ sizes: { 'a.ts': value } }, null, 2)}\n`);
    git(cwd, 'add', '-A');
    git(cwd, 'commit', '-m', `c${n}`);
    return git(cwd, 'rev-parse', 'HEAD');
  });
  return { cwd, commits };
}

const capture = () => {
  const out = [];
  const errs = [];
  return { out, errs, io: (cwd) => ({ cwd, log: (l) => out.push(String(l)), err: (l) => errs.push(String(l)) }) };
};

describe('raisesSince', () => {
  // The three histories are only read, so each is built once, and every process start happens here.
  let raisedResult;
  let loweredResult;
  let noBaseResult;
  let mainRaised;
  let mainLowered;
  let cli;

  beforeAll(() => {
    const raised = repoWithLimits([10, 12]);
    const lowered = repoWithLimits([10, 8]);
    const noBase = repoWithLimits([null, 12]);
    cli = spawnSync(process.execPath, [script, '--base', raised.commits[0]], { cwd: raised.cwd, encoding: 'utf8' });
    raisedResult = raisesSince(raised.commits[0], { cwd: raised.cwd });
    loweredResult = raisesSince(lowered.commits[0], { cwd: lowered.cwd });
    noBaseResult = raisesSince(noBase.commits[0], { cwd: noBase.cwd });
    const c1 = capture();
    mainRaised = { code: main(['--base', raised.commits[0]], c1.io(raised.cwd)), out: c1.out, errs: c1.errs };
    const c2 = capture();
    mainLowered = { code: main(['--base', lowered.commits[0]], c2.io(lowered.cwd)), out: c2.out, errs: c2.errs };
  });

  it('reports a limit raised by a direct push to main', () => {
    expect(raisedResult.status).toBe('raised');
    expect(raisedResult.raises).toEqual([{ path: 'sizes.a.ts', before: 10, after: 12, kind: 'raised' }]);
  });

  it('the real CLI exits 1 and names the path', () => {
    expect(cli.status).toBe(1);
    expect(cli.stderr).toContain('sizes.a.ts: 10 -> 12');
  });

  it('main returns 1 and names the path', () => {
    expect(mainRaised.code).toBe(1);
    expect(mainRaised.errs.join('\n')).toContain('sizes.a.ts: 10 -> 12');
  });

  it('main returns 0 when the value is lowered', () => {
    expect(mainLowered.code).toBe(0);
    expect(mainLowered.out.join('\n')).toContain('no limit rose since');
  });

  it('passes a lowered value', () => {
    expect(loweredResult).toEqual({ status: 'ok', raises: [] });
  });

  it('has nothing to compare when the base has no limits file', () => {
    expect(noBaseResult).toEqual({ status: 'no-base-file', raises: [] });
  });
});

const rc = (allow, rule = 'p/r') => ({ rules: { [rule]: ['error', { allow }] } });

describe('oxlintAllowSections', () => {
  it('returns one section per rule with an allow map', () => {
    const json = { rules: { 'p/r': ['error', { allow: { 'a.ts': 2 } }], 'x/y': ['error', { other: 1 }], z: 'error', w: ['warn'] } };
    expect(oxlintAllowSections(json)).toEqual({ 'oxlint:p/r': { 'a.ts': 2 } });
  });

  it('tolerates a missing rules key and an empty input', () => {
    expect(oxlintAllowSections({})).toEqual({});
    expect(oxlintAllowSections(undefined)).toEqual({});
  });
});

// A throwaway repo: commit 0 has base .oxlintrc.json (or none), the working tree has head.
function repoWithOxlint(base, head) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ratchet-oxlint-'));
  dirs.push(cwd);
  git(cwd, 'init', '-b', 'main');
  git(cwd, 'config', 'user.name', 'Test');
  git(cwd, 'config', 'user.email', 'test@example.com');
  fs.writeFileSync(path.join(cwd, 'README.md'), 'x\n');
  if (base) fs.writeFileSync(path.join(cwd, '.oxlintrc.json'), JSON.stringify(base));
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-m', 'c0');
  fs.mkdirSync(path.join(cwd, 'scripts'));
  fs.writeFileSync(path.join(cwd, 'scripts', 'ratchet-limits.json'), '{}\n');
  fs.writeFileSync(path.join(cwd, '.oxlintrc.json'), JSON.stringify(head));
  return { cwd, base: git(cwd, 'rev-parse', 'HEAD') };
}

describe('raisesSince with .oxlintrc.json allow maps', () => {
  let rawRaised;
  let newFile;
  let newRule;
  let lowered;
  let noBase;

  beforeAll(() => {
    const run = (base, head) => {
      const r = repoWithOxlint(base, head);
      return raisesSince(r.base, { cwd: r.cwd });
    };
    rawRaised = run(rc({ 'a.ts': 1 }), rc({ 'a.ts': 2 }));
    newFile = run(rc({ 'a.ts': 1 }), rc({ 'a.ts': 1, 'b.ts': 1 }));
    newRule = run(rc({ 'a.ts': 1 }), { rules: { ...rc({ 'a.ts': 1 }).rules, 'n/new': ['error', { allow: { 'c.ts': 3 } }] } });
    lowered = run(rc({ 'a.ts': 3, 'b.ts': 1 }), rc({ 'a.ts': 2 }));
    noBase = run(null, rc({ 'a.ts': 2 }));
  });

  it('flags a raised per-file count and names rule and file', () => {
    expect(rawRaised.status).toBe('raised');
    expect(rawRaised.raises).toEqual([{ path: 'oxlint:p/r.a.ts', before: 1, after: 2, kind: 'raised' }]);
  });

  it('flags a new file added to an existing allow map', () => {
    expect(newFile.raises.map((x) => x.path)).toEqual(['oxlint:p/r.b.ts']);
  });

  it('passes a whole new rule with an allow map', () => {
    expect(newRule.status).toBe('ok');
  });

  it('passes lowered and removed entries', () => {
    expect(lowered.status).toBe('ok');
  });

  it('a base with no .oxlintrc.json contributes nothing', () => {
    expect(noBase).toEqual({ status: 'no-base-file', raises: [] });
  });
});

// A throwaway repo whose commit 0 holds `files` and the base .oxlintrc.json; the working tree has the head
// config and rewrites the files named in `touch`.
function repoWithLintedFiles(base, head, { files, touch = [] }) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ratchet-untouched-'));
  dirs.push(cwd);
  git(cwd, 'init', '-b', 'main');
  git(cwd, 'config', 'user.name', 'Test');
  git(cwd, 'config', 'user.email', 'test@example.com');
  fs.mkdirSync(path.join(cwd, 'scripts'));
  fs.writeFileSync(path.join(cwd, 'scripts', 'ratchet-limits.json'), '{}\n');
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true });
    fs.writeFileSync(path.join(cwd, f), 'test.setTimeout(90_000);\n');
  }
  fs.writeFileSync(path.join(cwd, '.oxlintrc.json'), JSON.stringify(base));
  git(cwd, 'add', '-A');
  git(cwd, 'commit', '-m', 'c0');
  fs.writeFileSync(path.join(cwd, '.oxlintrc.json'), JSON.stringify(head));
  for (const f of touch) fs.appendFileSync(path.join(cwd, f), 'test.setTimeout(120_000);\n');
  return { cwd, base: git(cwd, 'rev-parse', 'HEAD') };
}

describe('raisesSince: a rule that sees more in code nobody touched', () => {
  const files = ['e2e/a.spec.js', 'e2e/b.spec.js'];
  const one = rc({ 'e2e/a.spec.js': 1 });
  const withB = rc({ 'e2e/a.spec.js': 1, 'e2e/b.spec.js': 2 });
  let addedUntouched;
  let raisedUntouched;
  let addedEdited;
  let raisedEdited;
  let addedMissing;

  beforeAll(() => {
    const run = (base, head, opts) => {
      const r = repoWithLintedFiles(base, head, opts);
      return raisesSince(r.base, { cwd: r.cwd });
    };
    addedUntouched = run(one, withB, { files });
    raisedUntouched = run(one, rc({ 'e2e/a.spec.js': 2 }), { files });
    addedEdited = run(one, withB, { files, touch: ['e2e/b.spec.js'] });
    raisedEdited = run(one, rc({ 'e2e/a.spec.js': 2 }), { files, touch: ['e2e/a.spec.js'] });
    addedMissing = run(one, rc({ 'e2e/a.spec.js': 1, 'e2e/new.spec.js': 1 }), { files: ['e2e/a.spec.js'] });
  });

  it('passes a new allow entry for a file the change leaves as it was', () => {
    expect(addedUntouched).toEqual({ status: 'ok', raises: [] });
  });

  it('passes a raised count for a file the change leaves as it was', () => {
    expect(raisedUntouched.status).toBe('ok');
  });

  it('still flags a new entry for a file the change edits', () => {
    expect(addedEdited.raises).toEqual([{ path: 'oxlint:p/r.e2e/b.spec.js', before: undefined, after: 2, kind: 'added' }]);
  });

  it('still flags a raised count for a file the change edits', () => {
    expect(raisedEdited.status).toBe('raised');
  });

  it('still flags an entry for a file the base never had', () => {
    expect(addedMissing.raises.map((x) => x.path)).toEqual(['oxlint:p/r.e2e/new.spec.js']);
  });
});
