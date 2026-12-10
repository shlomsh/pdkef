import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpResponse } from 'msw';
import { POST, GET } from '../../api/report.ts';
import { answerInTurn, answerNetwork } from '../test/support/network.ts';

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
const body = JSON.stringify(report);
const post = () => POST(new Request('https://pdkef.com/api/report', { method: 'POST', body }));
const PIPELINE = 'https://store.invalid/pipeline';
const answerTotal = (total) => () => HttpResponse.json([{ result: total }, { result: 1 }]);
const storeAnswers = (...answers) => answerInTurn('post', PIPELINE, ...answers);
const sentPipelines = (seen) => Promise.all(seen.map((request) => request.clone().json()));
// The caps are per warm instance; a fresh module is a fresh instance.
const freshPoster = async (make) => {
  vi.resetModules();
  const { POST: fresh } = await import('../../api/report.ts');
  return (value) => fresh(make(value));
};
// The fields HINCRBY'd on rejects:<day>, across every pipeline sent.
const rejectCounts = async (seen) =>
  (await sentPipelines(seen)).flat().filter(([name, key]) => name === 'HINCRBY' && String(key).startsWith('rejects:')).map(([, , field]) => field);
const jsonRequest = (value) => new Request('https://pdkef.com/api/report', { method: 'POST', body: JSON.stringify(value) });

// What each path sends: [INCR], then (first count of the day: EXPIRE on the total, then) the counting commands.
function expiryContract(label, totalPrefix, value, countingFirst) {
  describe(`${label}: the day total expires once`, () => {
    beforeEach(() => {
      process.env.KV_REST_API_URL = 'https://store.invalid';
      process.env.KV_REST_API_TOKEN = 'test-token';
    });
    afterEach(() => {
      delete process.env.KV_REST_API_URL;
      delete process.env.KV_REST_API_TOKEN;
      vi.restoreAllMocks();
    });
    const totalKey = expect.stringMatching(new RegExp(`^${totalPrefix}:total:\\d{4}-\\d{2}-\\d{2}$`));

    it('first count of the day (INCR returns 1) sends the EXPIRE on the total with the counting pipeline', async () => {
      const send = await freshPoster(jsonRequest);
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      await send(value);
      const [cap, counting] = await sentPipelines(seen);
      expect(cap).toEqual([['INCR', totalKey]]);
      expect(counting[0]).toEqual(['EXPIRE', totalKey, 7776000]);
      expect(counting[1][0]).toBe(countingFirst);
    });

    it('a later count (INCR returns 7) sends no EXPIRE on the total', async () => {
      const send = await freshPoster(jsonRequest);
      const seen = storeAnswers(answerTotal(7), answerTotal(1));
      await send(value);
      const [cap, counting] = await sentPipelines(seen);
      expect(cap).toEqual([['INCR', totalKey]]);
      expect(counting[0][0]).toBe(countingFirst);
      expect(JSON.stringify(counting)).not.toContain(':total:');
    });

    it('past the cap sends exactly one command', async () => {
      const send = await freshPoster(jsonRequest);
      const seen = storeAnswers(answerTotal(3001));
      await send(value);
      expect(await sentPipelines(seen)).toEqual([[['INCR', totalKey]]]);
    });
  });
}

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
      storeAnswers(respond);
      const res = await post();
      expect(res.status).toBe(204);
      expect(await res.text()).toBe('');
      for (const call of errorSpy.mock.calls) expect(JSON.stringify(call)).not.toContain('A.1b.js');
    });
  }

  it('answers an empty 204 when the store is not configured, without calling out', async () => {
    delete process.env.KV_REST_API_URL;
    const seen = storeAnswers();
    const res = await post();
    expect(res.status).toBe(204);
    expect(seen).toHaveLength(0);
  });

  it('answers 204 and counts a body over the byte limit as an oversize reject', async () => {
    const seen = storeAnswers(answerTotal(1), answerTotal(1));
    const big = JSON.stringify({ ...report, name: 'A'.repeat(3000) });
    const res = await POST(new Request('https://pdkef.com/api/report', { method: 'POST', body: big }));
    expect(res.status).toBe(204);
    expect(await rejectCounts(seen)).toEqual(['oversize|other']);
  });

  it('stores exactly one sample, with only the sample keys', async () => {
    const seen = storeAnswers(answerTotal(1), answerTotal(1));
    expect((await post()).status).toBe(204);
    const commands = (await sentPipelines(seen)).flat();
    const hsets = commands.filter(([name]) => name === 'HSET');
    expect(hsets).toHaveLength(1);
    expect(Object.keys(JSON.parse(hsets[0][3])).sort()).toEqual(
      ['actions', 'age', 'engine', 'installed', 'stack', 'step', 'sw', 'tool'],
    );
  });

  it('counts an older build\'s eight-key report, storing an empty actions list', async () => {
    const seen = storeAnswers(answerTotal(1), answerTotal(1));
    const { actions: _drop, ...old } = report;
    expect((await POST(new Request('https://pdkef.com/api/report', { method: 'POST', body: JSON.stringify(old) }))).status).toBe(204);
    const commands = (await sentPipelines(seen)).flat();
    const hsets = commands.filter(([name]) => name === 'HSET');
    expect(hsets).toHaveLength(1);
    expect(JSON.parse(hsets[0][3]).actions).toEqual([]);
  });

  it.each([
    ['an unknown action name', ['add_files', 'not_a_real_action']],
    ['11 names', Array(11).fill('add_files')],
  ])('answers 204 and counts %s as a bad_report reject, never as a report', async (_, actions) => {
    const seen = storeAnswers(answerTotal(1), answerTotal(1));
    const res = await POST(new Request('https://pdkef.com/api/report', { method: 'POST', body: JSON.stringify({ ...report, actions }) }));
    expect(res.status).toBe(204);
    expect(await rejectCounts(seen)).toEqual(['bad_report|other']);
    expect(JSON.stringify(await sentPipelines(seen))).not.toContain('errors:');
  });

  it('answers an empty 204 to junk (counted as bad_json), and 405 only to a method no beacon uses', async () => {
    const seen = storeAnswers(answerTotal(1), answerTotal(1));
    const junk = await POST(new Request('https://pdkef.com/api/report', { method: 'POST', body: '{' }));
    expect(junk.status).toBe(204);
    expect(await junk.text()).toBe('');
    expect(await rejectCounts(seen)).toEqual(['bad_json|other']);
    expect(GET().status).toBe(405);
  });

  describe('rejected bodies', () => {
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Version/17.5 Safari/604.1';
    const send = (send, text, headers = {}) =>
      send(new Request('https://pdkef.com/api/report', { method: 'POST', headers: { 'user-agent': ua, ...headers }, body: text }));
    const cases = {
      'bad_json|ios-17': '{',
      'bad_report|ios-17': JSON.stringify({ ...report, step: 'not a step!' }),
      'bad_drop|ios-17': JSON.stringify({ kind: 'dropped', area: 'nope' }),
      'bad_event|ios-17': JSON.stringify({ name: 'tool_result_ready', properties: { tool: 'nope' } }),
      'bad_other|ios-17': JSON.stringify({ hello: 'world' }),
      'oversize|ios-17': JSON.stringify({ ...report, name: 'A'.repeat(3000) }),
    };
    for (const [field, text] of Object.entries(cases)) {
      it(`counts ${field.split('|')[0]} with its engine, as rejects:<day> after rejects:total:<day>`, async () => {
        const poster = await freshPoster((t) => t);
        const seen = storeAnswers(answerTotal(1), answerTotal(1));
        expect((await send(poster, text)).status).toBe(204);
        const calls = await sentPipelines(seen);
        expect(calls[0]).toEqual([['INCR', expect.stringMatching(/^rejects:total:\d{4}-\d{2}-\d{2}$/)]]);
        expect(calls[1][0][0]).toBe('EXPIRE');
        expect(calls[1].slice(1).map((c) => c[0])).toEqual(['HINCRBY', 'EXPIRE']);
        expect(calls[1][1][1]).toMatch(/^rejects:\d{4}-\d{2}-\d{2}$/);
        expect(calls[1][1][2]).toBe(field);
      });
    }

    it('counts an oversize content-length without reading the body', async () => {
      const poster = await freshPoster((t) => t);
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      await send(poster, '{}', { 'content-length': '9999' });
      expect(await rejectCounts(seen)).toEqual(['oversize|ios-17']);
    });

    it('past the reject cap counts nothing, and the next reject makes no store call', async () => {
      const poster = await freshPoster((t) => t);
      const seen = storeAnswers(answerTotal(201));
      expect((await send(poster, '{')).status).toBe(204);
      expect(await sentPipelines(seen)).toEqual([[['INCR', expect.stringMatching(/^rejects:total:/)]]]);
      expect((await send(poster, '{')).status).toBe(204);
      expect(seen).toHaveLength(1);
    });

    it('counts the 200th reject of the day', async () => {
      const poster = await freshPoster((t) => t);
      const seen = storeAnswers(answerTotal(200), answerTotal(1));
      await send(poster, '{');
      expect(await rejectCounts(seen)).toEqual(['bad_json|ios-17']);
    });

    it('makes no store call when the store is not configured', async () => {
      delete process.env.KV_REST_API_URL;
      const seen = storeAnswers();
      expect((await POST(new Request('https://pdkef.com/api/report', { method: 'POST', body: '{' }))).status).toBe(204);
      expect(seen).toHaveLength(0);
    });

    it('keeps the reject cap apart from the error cap', async () => {
      const poster = await freshPoster((t) => t);
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      await send(poster, '{');
      expect(await rejectCounts(seen)).toEqual(['bad_json|ios-17']);
      expect(JSON.stringify(await sentPipelines(seen))).not.toContain('errors:');
    });
  });

  describe('drop records', () => {
    const drop = { kind: 'dropped', area: 'drafts', step: 'export', reason: 'ignored', type: 'DOMException', name: 'AbortError' };
    const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Version/17.5 Safari/604.1';
    const postDrop = (poster) =>
      poster(new Request('https://pdkef.com/api/report', { method: 'POST', headers: { 'user-agent': ua }, body: JSON.stringify(drop) }));

    it('runs the error cap, then exactly one HINCRBY on drops:<day> and an EXPIRE, no HSET', async () => {
      const poster = await freshPoster((t) => t);
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      expect((await postDrop(poster)).status).toBe(204);
      const calls = await sentPipelines(seen);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toEqual([['INCR', expect.stringMatching(/^errors:total:/)]]);
      expect(calls[1].map((c) => c[0])).toEqual(['EXPIRE', 'HINCRBY', 'EXPIRE']);
      expect(calls[1][1][1]).toMatch(/^drops:\d{4}-\d{2}-\d{2}$/);
      expect(calls[1][1][2]).toBe('drafts|export|ignored|DOMException|AbortError|-|ios-17|-');
      expect(JSON.stringify(calls)).not.toContain('rejects:');
    });

    it('past the error cap is not counted', async () => {
      const poster = await freshPoster((t) => t);
      const seen = storeAnswers(answerTotal(1001));
      await postDrop(poster);
      expect(await sentPipelines(seen)).toEqual([[['INCR', expect.stringMatching(/^errors:total:/)]]]);
    });

    it('past the error cap, the rest of the day reaches the store no more', async () => {
      const poster = await freshPoster((t) => t);
      const seen = storeAnswers(answerTotal(1001));
      await postDrop(poster);
      await postDrop(poster);
      expect(await sentPipelines(seen)).toEqual([[['INCR', expect.stringMatching(/^errors:total:/)]]]);
    });
  });

  describe('maintenance events', () => {
    const event = { name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'not_started' } };
    const postJson = (value) =>
      POST(
        new Request('https://pdkef.com/api/report', {
          method: 'POST',
          headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Version/17.5 Safari/604.1' },
          body: JSON.stringify(value),
        }),
      );

    it('runs the cap pipeline, then exactly one HINCRBY and no HSET', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      expect((await postJson(event)).status).toBe(204);
      const calls = await sentPipelines(seen);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toEqual([['INCR', expect.stringMatching(/^errors:total:/)]]);
      const commands = calls.flat();
      expect(commands.filter(([name]) => name === 'HSET')).toHaveLength(0);
      const hincrbys = commands.filter(([name]) => name === 'HINCRBY');
      expect(hincrbys).toHaveLength(1);
      expect(hincrbys[0][1]).toMatch(/^events:\d{4}-\d{2}-\d{2}$/);
      expect(hincrbys[0][2]).toBe('sign_form_detection|failure|not_started|ios-17');
    });

    it('counts a detection success with its page kind into the field string', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      const success = { name: 'sign_form_detection', properties: { outcome: 'success', field_count_bucket: 'one_to_five', page_kind: 'image' } };
      expect((await postJson(success)).status).toBe(204);
      const hincrbys = (await sentPipelines(seen)).flat().filter(([name]) => name === 'HINCRBY');
      expect(hincrbys).toHaveLength(1);
      expect(hincrbys[0][2]).toBe('sign_form_detection|success|one_to_five|image|ios-17');
    });

    it('counts an sw_install failure as exactly one HINCRBY with its reason and bucket (MEM-24)', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      const sw = { name: 'sw_install', properties: { outcome: 'failure', reason: 'files_missed', missed: '2-5' } };
      expect((await postJson(sw)).status).toBe(204);
      const commands = (await sentPipelines(seen)).flat();
      expect(commands.filter(([name]) => name === 'HSET')).toHaveLength(0);
      const hincrbys = commands.filter(([name]) => name === 'HINCRBY');
      expect(hincrbys).toHaveLength(1);
      expect(hincrbys[0][1]).toMatch(/^events:\d{4}-\d{2}-\d{2}$/);
      expect(hincrbys[0][2]).toBe('sw_install|failure|files_missed|2-5|ios-17');
    });

    it('rejects a malformed sw_install as a reject, not an event (MEM-24)', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      const bad = { name: 'sw_install', properties: { outcome: 'failure', reason: 'storage', missed: '0', url: '/x' } };
      expect((await postJson(bad)).status).toBe(204);
      expect((await rejectCounts(seen)).length).toBe(1);
      expect(JSON.stringify(await sentPipelines(seen))).not.toMatch(/events:|errors:/);
    });

    const rejected = {
      'an extra property': { ...event, properties: { ...event.properties, note: 'x' } },
      'an unknown error_code': { ...event, properties: { outcome: 'failure', error_code: 'boom' } },
      'a success with an error_code': { ...event, properties: { outcome: 'success', error_code: 'not_started' } },
      'both report and event keys': { ...report, ...event },
    };
    for (const [what, value] of Object.entries(rejected)) {
      it(`answers 204 and counts a reject, not an event, for ${what}`, async () => {
        const seen = storeAnswers(answerTotal(1), answerTotal(1));
        expect((await postJson(value)).status).toBe(204);
        expect((await rejectCounts(seen)).length).toBe(1);
        expect(JSON.stringify(await sentPipelines(seen))).not.toMatch(/events:|errors:/);
      });
    }
  });

  describe('usage events', () => {
    const usage = { name: 'tool_result_ready', properties: { tool: 'merge' } };
    const postUsage = (value) =>
      POST(new Request('https://pdkef.com/api/report', { method: 'POST', body: JSON.stringify(value) }));

    it('runs the usage cap, then exactly one HINCRBY on usage:<day>, never errors:total', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      expect((await postUsage(usage)).status).toBe(204);
      const calls = await sentPipelines(seen);
      expect(calls).toHaveLength(2);
      expect(calls[0]).toEqual([['INCR', expect.stringMatching(/^usage:total:\d{4}-\d{2}-\d{2}$/)]]);
      const commands = calls.flat();
      const hincrbys = commands.filter(([name]) => name === 'HINCRBY');
      expect(hincrbys).toHaveLength(1);
      expect(hincrbys[0][1]).toMatch(/^usage:\d{4}-\d{2}-\d{2}$/);
      expect(hincrbys[0][2]).toBe('tool_result_ready|merge');
      expect(JSON.stringify(commands)).not.toContain('errors:total');
    });

    it('does not count usage sent to a deploy address (*.vercel.app), where Vercel checks the build', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      const request = new Request('https://pdkef-g86om7tjf-team.vercel.app/api/report', { method: 'POST', body: JSON.stringify(usage) });
      expect((await POST(request)).status).toBe(204);
      expect(seen).toHaveLength(0);
    });

    // The caps are per warm instance; a fresh module is a fresh instance.
    const freshPost = async () => {
      vi.resetModules();
      const { POST: fresh } = await import('../../api/report.ts');
      return (value) => fresh(new Request('https://pdkef.com/api/report', { method: 'POST', body: JSON.stringify(value) }));
    };

    it('does not count past the usage cap, and the next event makes no store call', async () => {
      const send = await freshPost();
      const seen = storeAnswers(answerTotal(3001));
      expect((await send(usage)).status).toBe(204);
      expect(seen).toHaveLength(1);
      expect(JSON.stringify(await sentPipelines(seen))).not.toContain('HINCRBY');
      expect((await send(usage)).status).toBe(204);
      expect(seen).toHaveLength(1);
    });

    it('keeps the two caps apart: a capped error day still counts usage, and the reverse', async () => {
      const hincrbyKeys = async (seen) =>
        (await sentPipelines(seen)).flat().filter(([name]) => name === 'HINCRBY').map(([, key]) => key.split(':')[0]);

      let send = await freshPost();
      let seen = storeAnswers(answerTotal(9999), answerTotal(1), answerTotal(1));
      await send(report);
      expect(await hincrbyKeys(seen)).toEqual([]);
      await send(usage);
      expect(await hincrbyKeys(seen)).toEqual(['usage']);

      send = await freshPost();
      seen = storeAnswers(answerTotal(9999), answerTotal(1), answerTotal(1));
      await send(usage);
      expect(await hincrbyKeys(seen)).toEqual([]);
      await send(report);
      expect(await hincrbyKeys(seen)).toEqual(['errors']);
    });

    it('stores a build-stamped event under a three-part field', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      const stamped = { name: 'tool_operation_failed', properties: { tool: 'redact', build: '08e10cf' } };
      expect((await postUsage(stamped)).status).toBe(204);
      const hincrbys = (await sentPipelines(seen)).flat().filter(([name]) => name === 'HINCRBY');
      expect(hincrbys).toEqual([['HINCRBY', expect.stringMatching(/^usage:\d{4}-\d{2}-\d{2}$/), 'tool_operation_failed|redact|08e10cf', 1]]);
    });

    it('counts an event with an extra property as a bad_event reject, not as usage', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      const extra = { ...usage, properties: { ...usage.properties, note: 'x' } };
      expect((await postUsage(extra)).status).toBe(204);
      expect(await rejectCounts(seen)).toEqual(['bad_event|other']);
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

    it('counts a comment over 500 characters as a reject', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      const long = { name: 'tool_rating_comment', properties: { tool: 'merge', stars: 3, comment: 'x'.repeat(501) } };
      expect((await post(long)).status).toBe(204);
      expect(await rejectCounts(seen)).toEqual(['bad_event|other']);
      expect(JSON.stringify(await sentPipelines(seen))).not.toContain('rating:entries');
    });

    it('counts a bad rating as a reject', async () => {
      const seen = storeAnswers(answerTotal(1), answerTotal(1));
      const bad = { ...rating, properties: { tool: 'merge', stars: 6 } };
      expect((await post(bad)).status).toBe(204);
      expect(await rejectCounts(seen)).toEqual(['bad_event|other']);
      expect(JSON.stringify(await sentPipelines(seen))).not.toContain('rating:merge');
    });
  });
});

expiryContract('error report', 'errors', report, 'HINCRBY');
expiryContract('Sign event', 'errors', { name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'not_started' } }, 'HINCRBY');
expiryContract('usage event', 'usage', { name: 'tool_result_ready', properties: { tool: 'merge' } }, 'HINCRBY');
