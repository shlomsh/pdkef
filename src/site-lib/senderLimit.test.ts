import { describe, expect, it } from 'vitest';
import { createSenderLimit, senderOf } from './senderLimit.js';

const from = (address?: string) => senderOf(new Headers(address === undefined ? {} : { 'x-vercel-forwarded-for': address }));

describe('senderOf', () => {
  it('is the address Vercel names, and null without one', () => {
    expect(from('203.0.113.7')).toBe('203.0.113.7');
    expect(from()).toBeNull();
    expect(from('')).toBeNull();
  });

  it('counts an IPv6 network as one sender, and keeps IPv4 written as IPv6 apart', () => {
    expect(from('2001:db8:1:2:aaaa::1')).toBe(from('2001:db8:1:2:bbbb:1:2:3'));
    expect(from('2001:db8::1:0:0:1')).toBe(from('2001:db8:0:0:1::'));
    expect(from('2001:db8:1:2::1')).not.toBe(from('2001:db8:1:3::1'));
    expect(from('::ffff:203.0.113.7')).not.toBe(from('::ffff:203.0.113.8'));
  });
});

describe('createSenderLimit', () => {
  it('stops one sender at the limit and leaves the others alone', () => {
    const allow = createSenderLimit(2);
    expect([allow('a', 'd1'), allow('a', 'd1'), allow('a', 'd1')]).toEqual([true, true, false]);
    expect(allow('b', 'd1')).toBe(true);
  });

  it('starts over on a new day', () => {
    const allow = createSenderLimit(1);
    allow('a', 'd1');
    expect(allow('a', 'd1')).toBe(false);
    expect(allow('a', 'd2')).toBe(true);
  });

  it('never stops a request with no address: the daily cap still covers it', () => {
    const allow = createSenderLimit(1);
    expect([allow(null, 'd1'), allow(null, 'd1')]).toEqual([true, true]);
  });

  it('starts over rather than grow past the addresses it keeps', () => {
    const allow = createSenderLimit(1, 2);
    allow('a', 'd1');
    allow('b', 'd1');
    expect(allow('b', 'd1')).toBe(false);
    allow('c', 'd1');
    expect(allow('b', 'd1')).toBe(true);
  });
});
