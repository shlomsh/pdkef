import { describe, expect, it } from 'vitest';
import { GET } from '../../api/place.ts';

// Lives here, not beside the function: every .ts file under api/ deploys.
const ask = (headers) => GET(new Request('https://pdkef.com/api/place', { headers }));

describe('/api/place', () => {
  it('names the region and gives the country Vercel reports, and is never cached', async () => {
    const res = ask({ 'x-vercel-ip-country': 'KE', 'x-vercel-ip-country-region': '31', 'x-forwarded-for': '203.0.113.9' });
    expect(await res.json()).toEqual({ country: 'KE', place: 'Nakuru, Kenya' });
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
  it.each([
    ['a region the table does not know', { 'x-vercel-ip-country': 'TW', 'x-vercel-ip-country-region': '04' }, { country: 'TW', place: 'Taiwan' }],
    ['no headers', {}, {}],
    ['a header that is not a country', { 'x-vercel-ip-country': '<b>' }, {}],
  ])('says only what it knows: %s', async (_, headers, expected) => {
    expect(await ask(headers).json()).toEqual(expected);
  });
});
