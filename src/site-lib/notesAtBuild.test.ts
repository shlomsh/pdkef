import { describe, expect, it, vi } from 'vitest';
import { HttpResponse } from 'msw';
import { answerInTurn, answerNetwork, sentHeaders } from '../test/support/network.ts';
import { loadNotes, notesFromEnv } from './notesAtBuild.js';

// The build reads the approved notes once with the read-only token and never fails for want of the store.

const env = { KV_REST_API_URL: 'https://store.example/', KV_REST_API_READ_ONLY_TOKEN: 'ro' };
const note = (comment: string, extra = {}) => JSON.stringify({ tool: 'merge', stars: 5, comment, place: 'Nakuru, Kenya', ...extra });
const reply = (list: string[]) => [{ result: list }, { result: [] }];
const COMMANDS = [['LRANGE', 'rating:notes', -30, -1], ['LRANGE', 'rating:entries', -200, -1]];
const PIPELINE = 'https://store.example/pipeline';

answerNetwork();

const store = (...answers: Array<() => Response>) => answerInTurn('post', PIPELINE, ...answers);
const ok = (body: unknown) => () => HttpResponse.json(body as never);

describe('loadNotes', () => {
  it('reads the notes and the record in one pipeline with the read-only token, newest first', async () => {
    const seen = store(ok(reply([note('old'), note('new')])));
    const notes = await loadNotes(env);
    expect(notes.map((n) => n.comment)).toEqual(['new', 'old']);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://store.example/pipeline');
    expect(sentHeaders(seen[0])).toEqual({ authorization: 'Bearer ro', 'content-type': 'application/json' });
    expect(await seen[0].json()).toEqual(COMMANDS);
  });

  it('is empty, without a read and with one warning, when there is no URL or no read-only token', async () => {
    const warn = vi.spyOn(console, 'warn');
    const seen = store();
    expect(await loadNotes({})).toEqual([]);
    expect(await loadNotes({ KV_REST_API_URL: 'https://x', KV_REST_API_TOKEN: 'write' })).toEqual([]);
    expect(seen).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith('[notes] no read-only store token: this build shows no pinned notes');
    warn.mockRestore();
  });

  it('is empty and warns once on a network error, a bad status or an unreadable body', async () => {
    const warn = vi.spyOn(console, 'warn');
    store(() => HttpResponse.error(), () => new HttpResponse(null, { status: 500 }), () => new HttpResponse('not json'), ok({ not: 'an array' }));
    expect(await loadNotes(env)).toEqual([]);
    expect(await loadNotes(env)).toEqual([]);
    expect(await loadNotes(env)).toEqual([]);
    expect(await loadNotes(env)).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(4);
    warn.mockRestore();
  });

  it('drops malformed entries', async () => {
    const list = [note('ok'), '{broken', note('bad stars', { stars: 7 }), note('extra', { name: 'x' })];
    store(ok(reply(list)));
    expect((await loadNotes(env)).map((n) => n.comment)).toEqual(['ok']);
  });

  it('keeps every written note it reads, newest first and ahead of the votes, and fills a board of 27', async () => {
    const written = Array.from({ length: 11 }, (_, i) => note(`n${i}`));
    const vote = (i: number) => JSON.stringify({ tool: 'merge', stars: 5, country: `A${String.fromCharCode(65 + i)}` });
    store(ok([{ result: written }, { result: Array.from({ length: 26 }, (_, i) => vote(i)) }]));
    const notes = await loadNotes(env);
    expect(notes).toHaveLength(27);
    expect(notes.slice(0, 11).map((n) => n.comment)).toEqual(Array.from({ length: 11 }, (_, i) => `n${10 - i}`));
    expect(notes.slice(11).every((n) => n.comment === undefined)).toBe(true);
    expect(notes[11]!.country).toBe('AZ');
  });

  it('never shows words that were not approved, however much room the board has', async () => {
    const row = (comment: string, extra = {}) => JSON.stringify({ tool: 'sign', stars: 5, country: 'KE', comment, ...extra });
    const entries = [row('not approved'), row('not offered for showing', { show: false }), row('offered, waiting', { show: true, country: 'IL' })];
    store(ok([{ result: [note('approved')] }, { result: entries }]));
    const notes = await loadNotes(env);
    expect(notes.map((n) => n.comment)).toEqual(['approved']);
    expect(JSON.stringify(notes)).not.toMatch(/not approved|not offered|waiting/);
  });

  it('names a vote by region and country, one per tool and country', async () => {
    const vote = (extra = {}) => JSON.stringify({ tool: 'sign', stars: 4, country: 'KE', region: '31', ...extra });
    store(ok([{ result: [] }, { result: [vote(), vote()] }]));
    const notes = await loadNotes(env);
    expect(notes).toEqual([{ tool: 'sign', stars: 4, country: 'KE', region: 'Nakuru' }]);
  });
});

describe('notesFromEnv', () => {
  it('reads the store once however many pages ask', async () => {
    const seen = store(ok(reply([note('a')])));
    const a = notesFromEnv(env);
    const b = notesFromEnv(env);
    expect(await a).toEqual(await b);
    expect(seen).toHaveLength(1);
  });
});
