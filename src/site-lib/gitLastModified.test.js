import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  documentationSourceFiles,
  gitFileLastModifiedIso,
  gitToolEntryLastModifiedIso,
  lastModifiedFor,
  srcHistory,
  toolEntryLineRange,
} from './gitLastModified.js';

describe('documentationSourceFiles', () => {
  it('dates an English page by its YAML alone, never the shared route template', () => {
    // A refactor of `[contentPage].astro` must not re-date every guide: the
    // reader's copy lives in the YAML, so only the YAML's history counts.
    expect(documentationSourceFiles('how-to-sign-a-pdf-on-mac')).toEqual([
      'src/content/content-pages/how-to-sign-a-pdf-on-mac.yaml',
    ]);
  });

  it('dates a localized edition by its own translation file', () => {
    expect(documentationSourceFiles('install-pdf-app', 'he')).toEqual([
      'src/content/localized-pages/he/install-pdf-app.yaml',
    ]);
  });
});

describe('lastModifiedFor', () => {
  const YAML = 'src/content/content-pages/how-to-sign-a-pdf-on-mac.yaml';
  const TEMPLATE = 'src/pages/[contentPage].astro';
  let yaml;
  let template;
  let latestOfSet;
  let guideDate;
  let missingFile;
  let missingSet;

  beforeAll(() => {
    yaml = gitFileLastModifiedIso(YAML);
    template = gitFileLastModifiedIso(TEMPLATE);
    latestOfSet = lastModifiedFor([YAML, TEMPLATE]);
    guideDate = lastModifiedFor(documentationSourceFiles('how-to-sign-a-pdf-on-mac'));
    missingFile = gitFileLastModifiedIso('src/does-not-exist.yaml');
    missingSet = lastModifiedFor(['src/does-not-exist.yaml']);
  });

  it('reads a real commit date for a tracked file and picks the latest of a set', () => {
    expect(yaml).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(template).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(latestOfSet).toBe(yaml > template ? yaml : template);
  });

  it('dates an English guide by its YAML commit, unmoved by a later template commit', () => {
    expect(guideDate).toBe(yaml);
  });

  it('returns null when no file has history', () => {
    expect(missingFile).toBeNull();
    expect(missingSet).toBeNull();
  });
});

// 2026-09-14 shallow-clone incident: a `--depth 1` clone (CI's default, and
// close enough to Vercel's `--depth 10`) grafts its boundary commit in as a
// parentless root that appears to "add" every file, so `git log -1 -- <file>`
// for a file untouched inside the shallow window returns that boundary
// commit's date instead of refusing it. This pair proves the distinction
// directly against a real shallow clone, rather than trusting the shallow
// detection alone: the full worktree gives a real ISO date for a guide last
// touched well before HEAD, and a `--depth 1` clone of that same worktree
// gives null for the identical file.
describe('a shallow clone cannot date a file outside its window', () => {
  let shallowClone;
  let fullCloneValue;
  let shallowCloneOutput;

  beforeAll(() => {
    const repoRoot = execSync('git rev-parse --show-toplevel', { encoding: 'utf8' }).trim();
    shallowClone = fs.mkdtempSync(path.join(os.tmpdir(), 'pdkef-shallow-clone-test-'));
    execSync(`git clone --quiet --depth 1 file://${repoRoot} ${shallowClone}`, { encoding: 'utf8' });
    fullCloneValue = lastModifiedFor(documentationSourceFiles('how-to-sign-a-pdf-on-mac'));

    // Import the module by absolute file:// URL and run it with the shallow
    // clone as cwd, so its `git log` shells out against that clone's own
    // (shallow) .git rather than this worktree's.
    const moduleUrl = `file://${path.join(shallowClone, 'src/site-lib/gitLastModified.js')}`;
    const scriptFile = path.join(shallowClone, 'print-last-modified.mjs');
    fs.writeFileSync(
      scriptFile,
      `import { documentationSourceFiles, lastModifiedFor } from ${JSON.stringify(moduleUrl)};\n` +
        `console.log(JSON.stringify(lastModifiedFor(documentationSourceFiles('how-to-sign-a-pdf-on-mac'))));\n`,
    );
    shallowCloneOutput = execSync(`node "${scriptFile}"`, { cwd: shallowClone, encoding: 'utf8' }).trim();
  });

  afterAll(() => {
    if (shallowClone) fs.rmSync(shallowClone, { recursive: true, force: true });
  });

  it('dates the guide for real in the full clone, and refuses to date it in the shallow one', () => {
    expect(fullCloneValue).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(JSON.parse(shallowCloneOutput)).toBeNull();
  });
});

// Sitemap churn: `src/data/tools.js` holds every tool's copy, so dating a tool
// by the whole file re-dated all ten tool pages on every edit to any one of
// them (seven commits on 2026-09-28 left them all stamped with the last one).
// A tool is dated by the history of its own entry's lines instead.
describe('toolEntryLineRange', () => {
  const source = [
    'export const tools = [',
    '  {',
    "    slug: 'sign',",
    "    title: 'Sign',",
    '  },',
    '',
    '  {',
    "    slug: 'merge',",
    '    faq: [',
    '      { q: 1 },',
    '    ],',
    '  },',
    '];',
  ].join('\n');

  it('spans the entry from its opening brace to its closing one', () => {
    expect(toolEntryLineRange(source, 'sign')).toEqual({ start: 2, end: 5 });
    expect(toolEntryLineRange(source, 'merge')).toEqual({ start: 7, end: 12 });
  });

  it('returns null for a slug that has no entry', () => {
    expect(toolEntryLineRange(source, 'nope')).toBeNull();
  });
});

describe('gitToolEntryLastModifiedIso', () => {
  let repo;
  const git = (cmd, date) =>
    execSync(`git ${cmd}`, {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    });
  const write = (alpha, beta) =>
    fs.writeFileSync(
      path.join(repo, 'tools.js'),
      `export const tools = [\n  {\n    slug: 'alpha',\n    title: '${alpha}',\n  },\n\n  {\n    slug: 'beta',\n    title: '${beta}',\n  },\n];\n`,
    );

  let alphaDate;
  let betaDate;
  let gammaDate;

  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pdkef-tool-entry-test-'));
    git('init --quiet', '2026-01-01T00:00:00Z');
    git('config user.email t@example.com', '2026-01-01T00:00:00Z');
    git('config user.name t', '2026-01-01T00:00:00Z');
    write('a1', 'b1');
    git('add tools.js', '2026-01-01T00:00:00Z');
    git('commit --quiet -m first', '2026-01-01T00:00:00Z');
    write('a1', 'b2');
    git('commit --quiet -am beta-only', '2026-02-01T00:00:00Z');
    write('a2', 'b2');
    git('commit --quiet -am alpha-only', '2026-03-01T00:00:00Z');
    const opts = { file: 'tools.js', cwd: repo };
    alphaDate = gitToolEntryLastModifiedIso('alpha', opts);
    betaDate = gitToolEntryLastModifiedIso('beta', opts);
    gammaDate = gitToolEntryLastModifiedIso('gamma', opts);
  });

  afterAll(() => {
    if (repo) fs.rmSync(repo, { recursive: true, force: true });
  });

  it("dates each entry by the last commit that touched its own lines, not the file's", () => {
    expect(alphaDate).toBe('2026-03-01T00:00:00.000Z');
    expect(betaDate).toBe('2026-02-01T00:00:00.000Z');
  });

  it('returns null for a slug with no entry', () => {
    expect(gammaDate).toBeNull();
  });
});

// SEO-49: a commit that only restructures code (ARCH-101's src/lib move,
// ARCH-44's import alias rewrite) touched home components and so re-dated `/`
// and `/he/` with no word on either page changing. Such commits are listed in
// `.git-blame-ignore-revs`, and the date lookup skips them the way
// `git blame --ignore-revs-file` does.
describe('structure-only commits listed in .git-blame-ignore-revs', () => {
  let repo;
  const git = (cmd, date = '2026-01-01T00:00:00Z') =>
    execSync(`git ${cmd}`, {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    }).trim();
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), text);
  };
  const tools = (title, specifier) =>
    `import x from '${specifier}';\nexport const tools = [\n  {\n    slug: 'alpha',\n    title: '${title}',\n    icon: '${specifier}',\n  },\n];\n`;
  let refactor;
  let heroDate;
  let heroSetDate;
  let entryDate;
  let movedDate;

  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pdkef-ignore-revs-test-'));
    git('init --quiet');
    git('config user.email t@example.com');
    git('config user.name t');
    write('home/Hero.astro', "import a from '../../lib/a.ts';\n<h1>One</h1>\n");
    write('tools.js', tools('a1', '../lib/a.ts'));
    git('add .');
    git('commit --quiet -m first', '2026-01-01T00:00:00Z');
    write('home/Hero.astro', "import a from '../../lib/a.ts';\n<h1>Two</h1>\n");
    write('tools.js', tools('a2', '../lib/a.ts'));
    git('commit --quiet -am content', '2026-02-01T00:00:00Z');
    write('home/Hero.astro', "import a from '#lib/a.ts';\n<h1>Two</h1>\n");
    write('home/Moved.astro', '<p>moved here</p>\n');
    write('tools.js', tools('a2', '#lib/a.ts'));
    git('add .');
    git('commit --quiet -m refactor', '2026-03-01T00:00:00Z');
    refactor = git('rev-parse HEAD');
    write('.git-blame-ignore-revs', `# imports use aliases\n${refactor}\n`);
    git('add .git-blame-ignore-revs');
    git('commit --quiet -m list', '2026-04-01T00:00:00Z');
    heroDate = gitFileLastModifiedIso('home/Hero.astro', { cwd: repo });
    heroSetDate = lastModifiedFor(['home/Hero.astro'], { cwd: repo });
    entryDate = gitToolEntryLastModifiedIso('alpha', { file: 'tools.js', cwd: repo });
    movedDate = gitFileLastModifiedIso('home/Moved.astro', { cwd: repo });
  });

  afterAll(() => {
    if (repo) fs.rmSync(repo, { recursive: true, force: true });
  });

  it('dates a file and a directory by the last commit before the listed one', () => {
    expect(heroDate).toBe('2026-02-01T00:00:00.000Z');
    expect(heroSetDate).toBe('2026-02-01T00:00:00.000Z');
  });

  it("dates a tool entry by its lines' last commit before the listed one", () => {
    expect(entryDate).toBe('2026-02-01T00:00:00.000Z');
  });

  it('keeps the date of a file that only listed commits ever touched, rather than dropping it', () => {
    // A listed commit only ever moves a date back to a real content change;
    // "no date" stays reserved for a shallow clone that cannot know.
    expect(movedDate).toBe('2026-03-01T00:00:00.000Z');
  });
});

describe("this repository's .git-blame-ignore-revs", () => {
  const repoRoot = execSync('git rev-parse --show-toplevel', { encoding: 'utf8' }).trim();
  const listedRevs = () =>
    fs
      .readFileSync(path.join(repoRoot, '.git-blame-ignore-revs'), 'utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'));
  const shallow = execSync('git rev-parse --is-shallow-repository', { encoding: 'utf8' }).trim() === 'true';
  // rev -> whether it is an ancestor of HEAD; a shallow clone skips the check, so it stays empty there.
  const isAncestor = new Map();

  beforeAll(() => {
    if (shallow) return;
    for (const rev of listedRevs()) {
      try {
        execSync(`git merge-base --is-ancestor ${rev} HEAD`, { cwd: repoRoot, stdio: 'ignore' });
        isAncestor.set(rev, true);
      } catch {
        isAncestor.set(rev, false);
      }
    }
  });

  it('lists full commit hashes', () => {
    const revs = listedRevs();
    expect(revs.length).toBeGreaterThan(0);
    for (const rev of revs) expect(rev).toMatch(/^[0-9a-f]{40}$/);
  });

  // A rebase rewrites a listed hash, and a stale one silently stops working.
  it.skipIf(shallow)('names only commits that exist in this history', () => {
    for (const rev of listedRevs()) expect(isAncestor.get(rev), rev).toBe(true);
  });
});

// One log of src/ answers for most files. It must agree with git's own per-file answer where history is not a
// line: a change a merge dropped is not when the page last changed, and the same edit on two branches is git's call.
describe('files dated from the shared log of src/', () => {
  let repo;
  const git = (cmd, date = '2026-01-01T00:00:00Z') =>
    execSync(`git ${cmd}`, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } }).trim();
  const write = (file, text) => fs.writeFileSync(path.join(repo, 'src', file), text);
  const files = ['plain.yaml', 'dropped.yaml', 'twice.yaml', 'reverted.yaml'];
  const dates = {};
  const gitSays = {};
  let shared;

  beforeAll(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pdkef-shared-log-test-'));
    git('init --quiet -b main');
    git('config user.email t@example.com');
    git('config user.name t');
    fs.mkdirSync(path.join(repo, 'src'));
    for (const file of files) write(file, 'one');
    git('add .');
    git('commit --quiet -m first');
    git('checkout --quiet -b side');
    write('dropped.yaml', 'side');
    write('twice.yaml', 'same');
    git('commit --quiet -am side', '2026-02-01T00:00:00Z');
    git('checkout --quiet main');
    write('twice.yaml', 'same');
    write('plain.yaml', 'two');
    write('reverted.yaml', 'two');
    git('commit --quiet -am main', '2026-03-01T00:00:00Z');
    write('reverted.yaml', 'one');
    git('commit --quiet -am revert', '2026-04-01T00:00:00Z');
    git('merge --quiet --no-commit --no-ff side', '2026-05-01T00:00:00Z');
    write('dropped.yaml', 'one');
    git('add .');
    git('commit --quiet -m merge', '2026-05-01T00:00:00Z');
    shared = srcHistory(repo);
    for (const file of files) {
      dates[file] = gitFileLastModifiedIso(`src/${file}`, { cwd: repo });
      gitSays[file] = new Date(git(`log -1 --format=%cI -- src/${file}`)).toISOString();
    }
  });

  afterAll(() => {
    if (repo) fs.rmSync(repo, { recursive: true, force: true });
  });

  it('gives every file the date git gives it', () => {
    expect(dates).toEqual(gitSays);
    expect(dates['dropped.yaml']).toBe('2026-01-01T00:00:00.000Z');
    expect(dates['plain.yaml']).toBe('2026-03-01T00:00:00.000Z');
  });

  it('answers from the shared log only where history leaves no doubt', () => {
    expect(shared.get('src/plain.yaml')).toBe('2026-03-01T00:00:00.000Z');
    expect(['dropped.yaml', 'twice.yaml', 'reverted.yaml'].map((file) => shared.get(`src/${file}`) ?? null)).toEqual([null, null, null]);
  });
});
