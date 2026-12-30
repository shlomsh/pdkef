import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpResponse } from 'msw';
import { POST, GET } from '../../api/report.ts';
import { answerInTurn, answerNetwork } from '../test/support/network.ts';
import { SENDER_DAILY_LIMIT } from './senderLimit.ts';

// The endpoint's whole contract with the person using a tool: whatever happens
// on our side - the store over quota, down, slow to answer garbage, or not
// configured - the reply is the same empty 204. A beacon never surfaces a
// response to the page, and the server must not give it one worth surfacing.
// Lives here, not beside the function: every .ts file under api/ deploys.

answerNetwork();

const report = {
  area: 'drafts',
  name: 'TypeError',
  stack: ['A.1b.js:1:2', 'B.2c.js:3:4'],
  step: 'export',
  tool: '/sign/',
  installed: false,
  sw: true,
  age: 'under_10s',
  actions: [],
};
const dropRecord = { kind: 'dropped', area: 'drafts', step: 'export', reason: 'ignored', type: 'DOMException', name: 'AbortError' };
// The plainest body the endpoint stores.
const body = JSON.stringify({ name: 'tool_rating', properties: { tool: 'merge', stars: 5 } });
const post = () => POST(new Request('https://pdkef.com/api/report', { method: 'POST', body }));
const PIPELINE = 'https://store.invalid/pipeline';
const answerTotal = (total) => () => HttpResponse.json([{ result: total }, { result: 1 }]);
const storeAnswers = (...answers) => answerInTurn('post', PIPELINE, ...answers);
const sentPipelines = (seen) => Promise.all(seen.map((request) => request.clone().json()));
const jsonRequest = (value) => new Request('https://pdkef.com/api/report', { method: 'POST', body: JSON.stringify(value) });

describe('/api/report stays silent', () => {
  let errorSpy;
  beforeEach(() => {
    process.env.KV_REST_API_URL = 'https://store.invalid';
    process.env.KV_REST_API_TOKEN = 'test-token';
    errorSpy = vi.spyOn(console, 'error');
  });
  afterEach(() => {
    delete process.env.KV_REST_API_URL;
    delete process.env.KV_REST_API_TOKEN;
    vi.restoreAllMocks();
  });

  const failures = {
    'the store is over quota (429)': () => HttpResponse.json({ error: 'max requests limit exceeded' }, { status: 429 }),
    'the store errors (500)': () => new HttpResponse('oops', { status: 500 }),
    'the store answers garbage': () => new HttpResponse('not json', { status: 200 }),
    'the network fails': () => HttpResponse.error(),
  };

  for (const [what, respond] of Object.entries(failures)) {
    it(`answers an empty 204 when ${what}`, async () => {
      const seen = storeAnswers(respond);
      const res = await post();
      expect(res.status).toBe(204);
      expect(await res.text()).toBe('');
      expect(seen.length).toBeGreaterThan(0);
      for (const call of errorSpy.mock.calls) expect(JSON.stringify(call)).not.toContain('tool_rating');
    });
  }

  it.each([
    ['a usage body', JSON.stringify({ name: 'tool_result_ready', properties: { tool: 'merge' } })],
    ['a maintenance body', JSON.stringify({ name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'not_started' } })],
    ['an sw_install body', JSON.stringify({ name: 'sw_install', properties: { outcome: 'failure', reason: 'files_missed', missed: '2-5' } })],
    ['an old error report', JSON.stringify(report)],
    ['an old drop record', JSON.stringify(dropRecord)],
    ['unparseable JSON', '{'],
    ['an oversize body', JSON.stringify({ ...report, name: 'A'.repeat(5000) })],
    ['an invalid rating', JSON.stringify({ name: 'tool_rating', properties: { tool: 'merge', stars: 6 } })],
  ])('answers an empty 204 to %s with no store request', async (_, text) => {
    const seen = storeAnswers(answerTotal(1), answerTotal(1));
    const res = await POST(new Request('https://pdkef.com/api/report', { method: 'POST', body: text }));
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(seen).toHaveLength(0);
  });

  it.each([
    ['padded past the byte limit', { body: body + ' '.repeat(5000) }],
    ['declared too long by content-length', { body, headers: { 'content-length': '9999' } }],
  ])('makes no store request for a valid rating %s', async (_, init) => {
    const seen = storeAnswers(answerTotal(1), answerTotal(1));
    expect((await POST(new Request('https://pdkef.com/api/report', { method: 'POST', ...init }))).status).toBe(204);
    expect(seen).toHaveLength(0);
  });

  it('answers an empty 204 when the store is not configured, without calling out', async () => {
    delete process.env.KV_REST_API_URL;
    const seen = storeAnswers();
    const res = await post();
    expect(res.status).toBe(204);
    expect(seen).toHaveLength(0);
  });

  it('answers 405 only to a method no beacon uses', () => {
    expect(GET().status).toBe(405);
  });

  describe('private feedback (PDK-299)', () => {
    const feedback = { name: 'feedback', properties: { kind: 'problem', tool: 'sign', moment: 'error', facts: {}, steps: [] } };

    it('keeps no place for the sender', async () => {
      const seen = storeAnswers(answerTotal(7), answerTotal(1));
      const headers = { 'x-vercel-ip-country': 'IL', 'x-vercel-ip-country-region': 'TA' };
      await POST(new Request('https://pdkef.com/api/report', { method: 'POST', headers, body: JSON.stringify(feedback) }));
      const sent = JSON.stringify(await sentPipelines(seen));
      expect(sent).toContain('feedback:entries');
      expect(sent).not.toMatch(/IL|country/);
    });

    it('has a cap of its own: past it ratings are still filed', async () => {
      vi.resetModules();
      const { POST: fresh } = await import('../../api/report.ts');
      const seen = storeAnswers(answerTotal(301), answerTotal(7), answerTotal(1));
      await fresh(jsonRequest(feedback));
      await fresh(jsonRequest(feedback));
      expect(seen).toHaveLength(1);
      await fresh(jsonRequest({ name: 'tool_rating', properties: { tool: 'merge', stars: 5 } }));
      expect(seen).toHaveLength(3);
    });
  });

  describe('star ratings', () => {
    const rating = { name: 'tool_rating', properties: { tool: 'merge', stars: 5 } };
    const post = (value) => POST(jsonRequest(value));

    it('issues HINCRBY rating:<tool> with no EXPIRE on it', async () => {
      const seen = storeAnswers(answerTotal(7), answerTotal(1));
      expect((await post(rating)).status).toBe(204);
      const commands = (await sentPipelines(seen)).flat();
      expect(commands[0]).toEqual(['INCR', expect.stringMatching(/^rating:total:\d{4}-\d{2}-\d{2}$/)]);
      expect(commands).toContainEqual(['HINCRBY', 'rating:merge', '5', 1]);
      expect(commands.filter(([name, key]) => name === 'EXPIRE' && key === 'rating:merge')).toEqual([]);
    });

    // The cap is per warm instance; a fresh module is a fresh instance.
    it('issues nothing past the cap', async () => {
      vi.resetModules();
      const { POST: fresh } = await import('../../api/report.ts');
      const seen = storeAnswers(answerTotal(301));
      expect((await fresh(jsonRequest(rating))).status).toBe(204);
      expect(JSON.stringify(await sentPipelines(seen))).not.toContain('HINCRBY');
      expect(seen).toHaveLength(1);
    });

    it('keeps a rating entry with the geo headers and no EXPIRE on it', async () => {
      const seen = storeAnswers(answerTotal(7), answerTotal(1));
      const request = new Request('https://pdkef.com/api/report', {
        method: 'POST',
        headers: { 'x-vercel-ip-country': 'IL', 'x-vercel-ip-country-region': 'TA' },
        body: JSON.stringify(rating),
      });
      expect((await POST(request)).status).toBe(204);
      const commands = (await sentPipelines(seen)).flat();
      const day = commands[0][1].slice('rating:total:'.length);
      expect(commands).toContainEqual(['HINCRBY', 'rating:merge', '5', 1]);
      expect(commands).toContainEqual(['RPUSH', 'rating:entries', JSON.stringify({ tool: 'merge', stars: 5, day, country: 'IL', region: 'TA' })]);
      expect(commands).toContainEqual(['LTRIM', 'rating:entries', -10000, -1]);
      expect(commands.filter(([name, key]) => name === 'EXPIRE' && key === 'rating:entries')).toEqual([]);
    });

    it('keeps a comment entry and counts no star', async () => {
      const seen = storeAnswers(answerTotal(7), answerTotal(1));
      const comment = { name: 'tool_rating_comment', properties: { tool: 'merge', stars: 3, comment: 'nice' } };
      expect((await post(comment)).status).toBe(204);
      const commands = (await sentPipelines(seen)).flat();
      const day = commands[0][1].slice('rating:total:'.length);
      expect(commands).toContainEqual(['RPUSH', 'rating:entries', JSON.stringify({ tool: 'merge', stars: 3, day, comment: 'nice' })]);
      expect(commands.filter(([name]) => name === 'HINCRBY')).toEqual([]);
    });

    const KEY = 'a'.repeat(32);
    const hashOf = async (key) =>
      Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))))
        .map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);

    it('stores the hash of a vote key as k, never the key', async () => {
      const seen = storeAnswers(answerTotal(7), answerTotal(1));
      expect((await post({ ...rating, properties: { ...rating.properties, key: KEY } })).status).toBe(204);
      const commands = (await sentPipelines(seen)).flat();
      const push = commands.find(([name]) => name === 'RPUSH');
      expect(JSON.parse(push[2]).k).toBe(await hashOf(KEY));
      expect(JSON.stringify(commands)).not.toContain(KEY);
    });

    describe('a change of vote', () => {
      const change = { name: 'tool_rating_change', properties: { tool: 'merge', key: KEY, stars: 2 } };
      const storedRow = async (o = {}) => JSON.stringify({ tool: 'merge', stars: 5, day: '2026-12-10', k: await hashOf(KEY), ...o });

      it('moves the count and rewrites the vote row, leaving the words as written', async () => {
        const rows = [await storedRow(), await storedRow({ comment: 'ok' })];
        const seen = storeAnswers(answerTotal(7), () => HttpResponse.json([{ result: rows }]), answerTotal(1));
        expect((await post(change)).status).toBe(204);
        const [, read, counting] = await sentPipelines(seen);
        expect(read).toEqual([['LRANGE', 'rating:entries', 0, -1]]);
        expect(counting).toEqual([
          ['LSET', 'rating:entries', 0, await storedRow({ stars: 2 })],
          ['HINCRBY', 'rating:merge', '5', -1],
          ['HINCRBY', 'rating:merge', '2', 1],
        ]);
      });

      it('writes nothing but the cap counter for an unknown key', async () => {
        const other = await storedRow({ k: 'c'.repeat(32) });
        const seen = storeAnswers(answerTotal(7), () => HttpResponse.json([{ result: [other] }]), answerTotal(1));
        expect((await post(change)).status).toBe(204);
        const commands = (await sentPipelines(seen)).flat();
        expect(commands.filter(([name]) => !['INCR', 'LRANGE', 'EXPIRE'].includes(name))).toEqual([]);
      });
    });

    it('stops one sender at its own limit, before the shared total, and keeps no address', async () => {
      const seen = storeAnswers(...Array(SENDER_DAILY_LIMIT * 2 + 2).fill(answerTotal(7)));
      const send = (address) => {
        const request = jsonRequest(rating);
        request.headers.set('x-vercel-forwarded-for', address);
        return POST(request);
      };
      for (let i = 0; i < SENDER_DAILY_LIMIT; i++) await send('203.0.113.7');
      const filed = seen.length;
      expect(filed).toBe(SENDER_DAILY_LIMIT * 2);
      expect((await send('203.0.113.7')).status).toBe(204);
      expect(seen).toHaveLength(filed);
      await send('203.0.113.8');
      expect(seen).toHaveLength(filed + 2);
      expect(JSON.stringify(await sentPipelines(seen))).not.toContain('203.0.113');
      expect(errorSpy).not.toHaveBeenCalled();
    });

    it('stores nothing for a comment over 500 characters', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      const long = { name: 'tool_rating_comment', properties: { tool: 'merge', stars: 3, comment: 'x'.repeat(501) } };
      expect((await post(long)).status).toBe(204);
      expect(seen).toHaveLength(0);
    });
  });
});
