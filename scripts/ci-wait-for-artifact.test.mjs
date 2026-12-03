import { describe, expect, it } from 'vitest';
import { decide, httpError, waitForArtifact } from './ci-wait-for-artifact.mjs';

/* scripts/ci-wait-for-artifact.mjs (ARCH-138): e2e jobs wait for the `dist` artifact
   of the parallel site-build job. Pure decision plus an injected polling loop. */

const art = (name = 'dist', expired = false) => ({ name, expired });
const job = (status, conclusion = null, name = 'site-build') => ({ name, status, conclusion });
const args = { name: 'dist', producer: 'site-build' };

describe('decide', () => {
  it('is ready on a matching unexpired artifact', () => {
    expect(decide({ ...args, artifacts: [art()], jobs: [job('in_progress')] }).state).toBe('ready');
  });
  it('does not treat an expired artifact as ready', () => {
    expect(decide({ ...args, artifacts: [art('dist', true)], jobs: [job('in_progress')] }).state).toBe('wait');
  });
  it('ignores artifacts with another name', () => {
    expect(decide({ ...args, artifacts: [art('other')], jobs: [job('in_progress')] }).state).toBe('wait');
  });
  it.each(['failure', 'cancelled', 'skipped'])('fails when the producer ended %s', (conclusion) => {
    const r = decide({ ...args, artifacts: [], jobs: [job('completed', conclusion)] });
    expect(r.state).toBe('failed');
    expect(r.reason).toContain('site-build');
    expect(r.reason).toContain(conclusion);
  });
  it('fails when the producer succeeded without the artifact', () => {
    expect(decide({ ...args, artifacts: [], jobs: [job('completed', 'success')] }).state).toBe('failed');
  });
  it.each(['in_progress', 'queued'])('waits while the producer is %s', (status) => {
    expect(decide({ ...args, artifacts: [], jobs: [job(status)] }).state).toBe('wait');
  });
  it('waits when the producer is not listed or lists are empty', () => {
    expect(decide({ ...args, artifacts: [], jobs: [job('completed', 'failure', 'other')] }).state).toBe('wait');
    expect(decide({ ...args, artifacts: [], jobs: [] }).state).toBe('wait');
  });
});

function harness({ artifactsByRound, jobsByRound, timeoutMs = 60000, intervalMs = 5000 }) {
  let t = 0;
  let round = 0;
  const logs = [];
  const at = (list) => list[Math.min(round, list.length - 1)];
  return {
    logs,
    elapsed: () => t,
    run: () =>
      waitForArtifact({
        ...args,
        timeoutMs,
        intervalMs,
        now: () => t,
        sleep: async (ms) => {
          t += ms;
          round += 1;
        },
        log: (l) => logs.push(l),
        fetchArtifacts: async () => {
          const v = at(artifactsByRound);
          if (v instanceof Error) throw v;
          return v;
        },
        fetchJobs: async () => at(jobsByRound),
      }),
  };
}

describe('waitForArtifact', () => {
  it('resolves ok after a few wait rounds', async () => {
    const h = harness({
      artifactsByRound: [[], [], [art()]],
      jobsByRound: [[job('queued')], [job('in_progress')], [job('in_progress')]],
    });
    expect(await h.run()).toEqual({ ok: true });
    expect(h.logs.length).toBeGreaterThan(0);
  });
  it('fails fast when the producer fails', async () => {
    const h = harness({ artifactsByRound: [[]], jobsByRound: [[job('in_progress')], [job('completed', 'failure')]] });
    const r = await h.run();
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('failure');
  });
  it('times out', async () => {
    const h = harness({ artifactsByRound: [[]], jobsByRound: [[job('in_progress')]], timeoutMs: 20000 });
    const r = await h.run();
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('timed out after 20 s');
  });
  it('counts a throwing fetcher as wait and later succeeds', async () => {
    const h = harness({
      artifactsByRound: [new Error('HTTP 502'), [art()]],
      jobsByRound: [[job('in_progress')]],
    });
    expect(await h.run()).toEqual({ ok: true });
    expect(h.logs.some((l) => l.includes('502'))).toBe(true);
  });
  it('confirms a finished producer without the artifact on a second poll, which covers API lag', async () => {
    const h = harness({
      artifactsByRound: [[], [art()]],
      jobsByRound: [[job('completed', 'success')]],
    });
    expect(await h.run()).toEqual({ ok: true });
  });
  it('fails after two polls in a row see the producer finished without the artifact', async () => {
    const h = harness({ artifactsByRound: [[]], jobsByRound: [[job('completed', 'success')]] });
    const r = await h.run();
    expect(r.ok).toBe(false);
    expect(r.reason).toContain('without uploading dist');
    expect(h.logs.filter((l) => l.includes('without uploading')).length).toBeGreaterThan(0);
  });
  it.each([401, 403, 404])('fails at once on HTTP %i: a bad token or path never recovers', async (status) => {
    const h = harness({ artifactsByRound: [httpError(status)], jobsByRound: [[job('in_progress')]], timeoutMs: 600000 });
    const r = await h.run();
    expect(r.ok).toBe(false);
    expect(r.reason).toContain(`HTTP ${status}`);
    expect(h.elapsed()).toBe(0);
  });
  it.each([500, 502, 429])('keeps waiting on HTTP %i', async (status) => {
    const h = harness({ artifactsByRound: [httpError(status), [art()]], jobsByRound: [[job('in_progress')]] });
    expect(await h.run()).toEqual({ ok: true });
  });
});
