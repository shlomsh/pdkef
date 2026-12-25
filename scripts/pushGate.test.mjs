// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commitsForMain, recordGate, refusal } from './pushGate.mjs';

const ZERO = '0'.repeat(40);

describe('commitsForMain', () => {
  it('takes what is pushed to main, whatever the local branch is called', () => {
    expect(commitsForMain(`refs/heads/work aaa refs/heads/main bbb\n`)).toEqual(['aaa']);
  });
  it('ignores other branches, a deletion and an empty push', () => {
    expect(commitsForMain(`refs/heads/main aaa refs/heads/work bbb\n(delete) ${ZERO} refs/heads/main bbb\n`)).toEqual([]);
    expect(commitsForMain('')).toEqual([]);
  });
});

describe('refusal', () => {
  it('passes only a PASS recorded for the same tree', () => {
    expect(refusal({ verdict: 'PASS', tree: 't1' }, 't1')).toBeNull();
    expect(refusal({ verdict: 'PASS', tree: 't1' }, 't2')).toContain('has not passed');
    expect(refusal({ verdict: 'FAIL', tree: 't1' }, 't1')).toContain('failed on this commit');
    expect(refusal(null, 't1')).toContain('has not passed');
    expect(refusal({ verdict: 'PASS', tree: null }, null)).toContain('has not passed');
  });
});

describe('the hook, in a real repository', () => {
  let dir;
  const seen = {};
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'push-gate-'));
    // Run from inside a git hook or rebase, GIT_DIR would point these commands at the real repository.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
    const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, env, encoding: 'utf8' });
    const push = (ref) => {
      const sha = git('rev-parse', 'HEAD').stdout.trim();
      return spawnSync('node', [resolve('scripts/pushGate.mjs')], { cwd: dir, env, encoding: 'utf8', input: `refs/heads/x ${sha} ${ref} ${ZERO}\n` });
    };
    git('init', '-q');
    writeFileSync(join(dir, 'a.txt'), 'one');
    git('add', '.');
    git('commit', '-qm', 'one');
    seen.withoutPass = push('refs/heads/main');
    seen.otherBranch = push('refs/heads/work');
    recordGate(dir, { verdict: 'PASS', tree: git('rev-parse', 'HEAD^{tree}').stdout.trim() });
    seen.withPass = push('refs/heads/main');
    git('commit', '-q', '--amend', '-m', 'reworded');
    seen.reworded = push('refs/heads/main');
    writeFileSync(join(dir, 'a.txt'), 'two');
    git('commit', '-qam', 'two');
    seen.newCommit = push('refs/heads/main');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('refuses main without a pass and never holds another branch', () => {
    expect(seen.withoutPass.status).toBe(1);
    expect(seen.withoutPass.stderr).toContain('npm run check:push');
    expect(seen.otherBranch.status).toBe(0);
  });
  it('allows main after a pass, also when only the message changed', () => {
    expect(seen.withPass.status).toBe(0);
    expect(seen.reworded.status).toBe(0);
  });
  it('refuses again once the content changes', () => {
    expect(seen.newCommit.status).toBe(1);
  });
});
