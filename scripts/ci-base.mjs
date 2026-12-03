// ARCH-136: CI diff base = the last green push/schedule run on main that is an ancestor of HEAD
// (like nx-set-shas, via gh). Not github.event.before: a red push followed by a docs-only push
// would reset the baseline and hide the failure. null means the caller runs everything.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const EVENTS = ['push', 'schedule'];

export function pickLastGreenBase({ runs, head, isAncestor }) {
  for (const r of runs) {
    if (r.conclusion !== 'success' || !EVENTS.includes(r.event) || r.head_sha === head) continue;
    let ok = false;
    try {
      ok = isAncestor(r.head_sha) === true;
    } catch {
      ok = false;
    }
    if (ok) return r.head_sha;
  }
  return null;
}

export function resolveLastGreenBase({ head, fetchRuns, isAncestor }) {
  try {
    return pickLastGreenBase({ runs: fetchRuns(), head, isAncestor });
  } catch {
    return null;
  }
}

function main() {
  const i = process.argv.indexOf('--head');
  const headArg = i > -1 ? process.argv[i + 1] : '';
  const repo = process.env.GITHUB_REPOSITORY;
  let head = headArg;
  try {
    // A ref such as origin/main must compare as the sha the runs list carries.
    if (headArg) head = execFileSync('git', ['rev-parse', `${headArg}^{commit}`], { encoding: 'utf8' }).trim();
  } catch {
    head = headArg;
  }
  if (!head || !repo) {
    console.error('ci-base: missing --head or GITHUB_REPOSITORY; the full suite runs');
    console.log('');
    return;
  }
  let runs = [];
  const fetchRuns = () => {
    const out = execFileSync(
      'gh',
      ['api', `repos/${repo}/actions/workflows/ci.yml/runs?branch=main&status=success&per_page=100`, '--jq', '.workflow_runs'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );
    runs = JSON.parse(out);
    return runs;
  };
  const isAncestor = (sha) => {
    try {
      execFileSync('git', ['merge-base', '--is-ancestor', sha, head], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  };
  const base = resolveLastGreenBase({ head, fetchRuns, isAncestor });
  if (base) {
    const r = runs.find((x) => x.head_sha === base);
    console.error(`ci-base: last green ancestor ${base.slice(0, 7)} (run ${r?.id}, ${r?.event})`);
  } else {
    console.error('ci-base: no green ancestor in the last 100 runs; the full suite runs');
  }
  console.log(base ?? '');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
