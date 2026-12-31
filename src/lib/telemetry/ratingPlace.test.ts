// @vitest-environment jsdom
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { answerNetwork, server } from '../../test/support/network.ts';
import { readRatingPlace } from './ratingPlace.ts';

answerNetwork();
const answer = (reply: () => Response) => server.use(http.get('*/api/place', reply));

describe('readRatingPlace', () => {
  it.each([
    [{ country: 'KE', region: 'Nakuru' }, { country: 'KE', region: 'Nakuru' }],
    [{ country: 'KE' }, { country: 'KE' }],
    [{ country: 'KE', region: 7 }, { country: 'KE' }],
    [{ region: 'Nakuru' }, null],
    [{ country: '../x' }, null],
  ])('reads %o as %o', async (reply, place) => {
    answer(() => HttpResponse.json(reply));
    expect(await readRatingPlace()).toEqual(place);
  });
  it.each([
    ['a page instead of an answer', () => new HttpResponse('<!doctype html>')],
    ['no function there', () => new HttpResponse(null, { status: 404 })],
    ['no network', () => HttpResponse.error()],
  ])('is null on %s', async (_, reply) => {
    answer(reply);
    expect(await readRatingPlace()).toBeNull();
  });
});
