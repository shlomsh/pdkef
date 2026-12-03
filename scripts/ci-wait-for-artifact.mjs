/* ARCH-138: e2e jobs overlap their setup with the site build, then wait here for the
   `dist` artifact that the parallel `site-build` job uploads in the same run. The wait
   fails fast when the producer job ends without the artifact, so a broken build never
   costs the full timeout. Node built-ins and global fetch only (runs in the Playwright container). */

import { pathToFileURL } from 'node:url';

export function decide({ artifacts, jobs, name, producer }) {
  if ((artifacts || []).some((a) => a.name === name && a.expired !== true)) {
    return { state: 'ready', reason: `artifact ${name} is available` };
  }
  const job = (jobs || []).find((j) => j.name === producer);
  if (job && job.status === 'completed') {
    return { state: 'failed', reason: `${producer} ${job.conclusion} without uploading ${name}` };
  }
  return { state: 'wait', reason: job ? `${producer} is ${job.status}` : `${producer} not started yet` };
}

export async function waitForArtifact({ name, producer, fetchArtifacts, fetchJobs, sleep, now, timeoutMs, intervalMs, log }) {
  const start = now();
  const secs = () => Math.round((now() - start) / 1000);
  let last = null;
  for (;;) {
    let result;
    try {
      const [artifacts, jobs] = await Promise.all([fetchArtifacts(), fetchJobs()]);
      result = decide({ artifacts, jobs, name, producer });
    } catch (err) {
      result = { state: 'wait', reason: `fetch failed (${err && err.message ? err.message : err}), retrying` };
    }
    if (result.reason !== last) {
      log(`[${secs()}s] ${result.state}: ${result.reason}`);
      last = result.reason;
    }
    if (result.state === 'ready') return { ok: true };
    if (result.state === 'failed') return { ok: false, reason: result.reason };
    if (now() - start >= timeoutMs) {
      return { ok: false, reason: `timed out after ${Math.round(timeoutMs / 1000)} s waiting for ${name} (${result.reason})` };
    }
    await sleep(intervalMs);
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, '')] = argv[i + 1];
  return out;
}

async function main() {
  const fail = (msg) => {
    console.log(`::error::ci-wait-for-artifact: ${msg}`);
    process.exit(1);
  };
  const args = parseArgs(process.argv.slice(2));
  const env = process.env;
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId } = env;
  if (!args.name || !args.producer) fail('--name and --producer are required');
  for (const [k, v] of Object.entries({ GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: runId })) {
    if (!v) fail(`${k} is required`);
  }
  const api = env.GITHUB_API_URL || 'https://api.github.com';
  const attempt = env.GITHUB_RUN_ATTEMPT || '1';
  const base = `${api}/repos/${repo}/actions/runs/${runId}`;
  const get = async (path) => {
    const res = await fetch(`${base}${path}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  const result = await waitForArtifact({
    name: args.name,
    producer: args.producer,
    fetchArtifacts: async () => (await get(`/artifacts?name=${encodeURIComponent(args.name)}&per_page=100`)).artifacts,
    fetchJobs: async () => (await get(`/attempts/${attempt}/jobs?per_page=100`)).jobs,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => Date.now(),
    timeoutMs: Number(args.timeout || 600) * 1000,
    intervalMs: Number(args.interval || 5) * 1000,
    log: (l) => console.log(`ci-wait-for-artifact: ${l}`),
  });
  if (!result.ok) fail(result.reason);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
