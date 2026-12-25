import { beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/* QUAL-33: every apt-touching CI step goes through scripts/ci-bounded-apt.sh,
   a wall-clock bound plus one retry. The workflow test runs everywhere; the
   behaviour tests need GNU `timeout`, so they run on Linux (CI's units job). */

const SCRIPT = 'scripts/ci-bounded-apt.sh';
const run = (args, env = {}) =>
  spawnSync('bash', [SCRIPT, ...args], {
    env: { ...process.env, CI_BOUNDED_APT_PREFIX: '', ...env },
    encoding: 'utf8',
  });

/** Every `run:` value in a workflow, block scalars joined, with its step name. */
function runBlocks(text) {
  const lines = text.split('\n');
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)(?:- )?run:\s*(.*)$/);
    if (!m) continue;
    const indent = m[1].length;
    let body = m[2].replace(/^[|>][-+]?$/, '');
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j];
      if (l.trim() !== '' && l.search(/\S/) <= indent) break;
      body += '\n' + l;
    }
    blocks.push(body);
  }
  return blocks;
}

/**
 * Every line of a run value that reaches an apt server must START with the bounded wrapper and two
 * integer bounds. QUAL-54: a step may now be a short script (restore cached .deb files, fall back to
 * apt), so the rule is per line, comments aside. `dpkg -i` of files already on disk asks no server
 * and is allowed bare; any other dpkg call is not.
 */
const TOUCHES_APT = /apt-get|\bapt\s|dpkg(?! -i\b)|install-deps/;
const BOUNDED = /^bash scripts\/ci-bounded-apt\.sh \d+ \d+ \S/;
const aptViolation = (block) => {
  if (/--with-deps/.test(block)) return 'uses --with-deps';
  for (const raw of block.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('#')) continue;
    if (TOUCHES_APT.test(line) && !BOUNDED.test(line)) return `unbounded apt step: ${line}`;
  }
  return null;
};

describe('the apt check itself', () => {
  it('rejects an unbounded command followed by the script name', () => {
    expect(aptViolation('apt-get install -y x && bash scripts/ci-bounded-apt.sh 1 2 true')).toMatch(/unbounded/);
  });
  it('rejects the script name only in a comment', () => {
    expect(aptViolation('# bash scripts/ci-bounded-apt.sh 120 300 x\napt-get install -y x')).toMatch(/unbounded/);
  });
  it('rejects a single bound and --with-deps', () => {
    expect(aptViolation('bash scripts/ci-bounded-apt.sh 120 apt-get update')).toMatch(/unbounded/);
    expect(aptViolation('npx playwright install --with-deps chromium')).toMatch(/with-deps/);
  });
  it('accepts a script whose apt line is bounded and whose dpkg only installs local files', () => {
    const script = 'debs="$RUNNER_TEMP/x"\nif [ "$HIT" != "true" ]; then\n  bash scripts/ci-bounded-apt.sh 120 300 bash -c "apt-get update" || true\nfi\nif sudo dpkg -i "$debs"/*.deb; then echo ok; fi';
    expect(aptViolation(script)).toBeNull();
  });
  it('rejects a script with one unbounded apt line, or a dpkg call that is not a local install', () => {
    expect(aptViolation('bash scripts/ci-bounded-apt.sh 120 300 true\nsudo apt-get install -y x')).toMatch(/unbounded/);
    expect(aptViolation('if ok; then sudo apt-get update; fi')).toMatch(/unbounded/);
    expect(aptViolation('sudo dpkg --configure -a')).toMatch(/unbounded/);
  });
  it('accepts a bounded command', () => {
    expect(aptViolation('bash scripts/ci-bounded-apt.sh 120 300 npx playwright install-deps chromium')).toBeNull();
  });
});

describe('CI apt steps are bounded', () => {
  const dir = '.github/workflows';
  const files = readdirSync(dir).filter((f) => f.endsWith('.yml'));
  for (const f of files) {
    const blocks = runBlocks(readFileSync(join(dir, f), 'utf8'));
    it(`${f}: no run uses --with-deps; apt runs start with the bounded wrapper`, () => {
      for (const b of blocks) expect(aptViolation(b)).toBeNull();
    });
  }
});

describe('ci-bounded-apt.sh usage', () => {
  it('needs two bounds and a command', () => {
    // oxlint-disable-next-line landmines/no-cold-start-in-test -- the bash wrapper's timeout and retries are what this runs
    const r = run(['5', 'echo']);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/usage/);
  });
});

describe('ci-bounded-apt.sh without timeout', () => {
  let bash;
  beforeAll(() => {
    bash = spawnSync('bash', ['-c', 'command -v bash'], { encoding: 'utf8' }).stdout.trim();
  });
  it('fails with a clear message instead of running unbounded', () => {
    const dir = mkdtempSync(join(tmpdir(), 'nopath-'));
    // oxlint-disable-next-line landmines/no-cold-start-in-test -- the bash wrapper's timeout and retries are what this runs
    const r = spawnSync(bash, [SCRIPT, '5', '5', 'echo', 'ran'], {
      env: { PATH: dir, CI_BOUNDED_APT_PREFIX: '' },
      encoding: 'utf8',
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/timeout/);
    expect(r.stdout).not.toContain('ran');
  });
});

describe.runIf(process.platform === 'linux')('ci-bounded-apt.sh behaviour (GNU timeout)', () => {
  const counter = () => join(mkdtempSync(join(tmpdir(), 'apt-')), 'n');
  const count = (f) => (existsSync(f) ? readFileSync(f, 'utf8').length : 0);

  it('runs once and exits 0 on first success', () => {
    const f = counter();
    // oxlint-disable-next-line landmines/no-cold-start-in-test -- the bash wrapper's timeout and retries are what this runs
    const r = run(['5', '5', 'bash', '-c', `printf x >> ${f}`]);
    expect(r.status).toBe(0);
    expect(count(f)).toBe(1);
  });

  it('runs exactly twice on persistent failure and returns its status', () => {
    const f = counter();
    // oxlint-disable-next-line landmines/no-cold-start-in-test -- the bash wrapper's timeout and retries are what this runs
    const r = run(['5', '5', 'bash', '-c', `printf x >> ${f}; exit 7`]);
    expect(r.status).toBe(7);
    expect(count(f)).toBe(2);
    expect(r.stdout).toContain('::warning::');
  });

  it('succeeds on the retry after one failure', () => {
    const f = counter();
    // oxlint-disable-next-line landmines/no-cold-start-in-test -- the bash wrapper's timeout and retries are what this runs
    const r = run(['5', '5', 'bash', '-c', `printf x >> ${f}; [ "$(wc -c < ${f})" -ge 2 ]`]);
    expect(r.status).toBe(0);
    expect(count(f)).toBe(2);
  });

  // Only the attempt under test runs into its 1 s bound, and `timeout`'s own exit status (124) says it was killed.
  // apt-get runs as a grandchild (npx -> playwright -> apt-get). If the runner's
  // timeout signalled only its direct child, a killed attempt would leave apt holding
  // the dpkg lock and the retry would fail on it. Ubuntu 26.04 ships uutils coreutils,
  // so this proves the process-group kill on the image CI actually uses.
  // The grandchild lets go of our pipes, or `run` would only return once it had ended by itself.
  it('kills a command that outlives the first bound, grandchildren too, and retries', () => {
    const f = counter();
    const pid = counter();
    // oxlint-disable-next-line landmines/no-cold-start-in-test -- the bash wrapper's timeout and retries are what this runs
    const r = run(['1', '5', 'bash', '-c', `printf x >> ${f}; [ "$(wc -c < ${f})" -ge 2 ] && exit 0; sleep 10 >/dev/null 2>&1 & echo $! > ${pid}; wait`]);
    expect(r.stdout).toContain('attempt 1 of 2 failed (exit 124, bound 1s)');
    expect(r.status).toBe(0);
    expect(count(f)).toBe(2);
    // A killed process stays listed as a zombie (Z) until something reaps it, so read its state, not whether it is listed.
    const running = (id) => {
      try { return !/\) [ZX] /.test(readFileSync(`/proc/${id}/stat`, 'utf8')); } catch { return false; }
    };
    expect(running(process.pid)).toBe(true);
    const child = readFileSync(pid, 'utf8').trim();
    expect(child).toMatch(/^\d+$/);
    // The signal may still be on its way: look for up to 3 s, which only a surviving child uses up.
    for (let look = 0; look < 30 && running(child); look++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    expect(running(child)).toBe(false);
  });

  it('bounds the retry by the second number', () => {
    const f = counter();
    // Attempt 1 fails fast; attempt 2 outlives the 1 s retry bound, far below the first one.
    // oxlint-disable-next-line landmines/no-cold-start-in-test -- the bash wrapper's timeout and retries are what this runs
    const r = run(['20', '1', 'bash', '-c', `printf x >> ${f}; [ "$(wc -c < ${f})" -ge 2 ] || exit 7; sleep 10`]);
    expect(r.stdout).toContain('attempt 1 of 2 failed (exit 7, bound 20s)');
    expect(r.stdout).toContain('attempt 2 of 2 failed (exit 124, bound 1s)');
    expect(r.status).toBe(124);
    expect(count(f)).toBe(2);
  });
});
