import { describe, expect, it } from 'vitest';
import { CHUNK_FAILURE_EVENT } from '#lib/app/chunkFailureHandoff.ts';
import { classifyOpenFailure, describeRunFailure } from './openFailure.ts';
import { UnreadablePdfError, WrongPasswordError } from './security.js';

const chunk = () => new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');
const targetThat = (accept: boolean) => {
  const target = new EventTarget();
  target.addEventListener(CHUNK_FAILURE_EVENT, (event) => { if (accept) event.preventDefault(); });
  return target;
};
const lines = { wrongPassword: 'wrong', damaged: 'damaged', unlockFailed: 'unlock failed', protectFailed: 'protect failed', errorFallback: 'fallback', incorrectPassword: 'incorrect', offline: 'offline' };

describe('classifyOpenFailure', () => {
  it('online chunk failure the listener takes: reloading, also when wrapped', () => {
    expect(classifyOpenFailure(chunk(), { online: true, target: targetThat(true) })).toBe('reloading');
    expect(classifyOpenFailure(new UnreadablePdfError(chunk()), { online: true, target: targetThat(true) })).toBe('reloading');
  });
  it('online chunk failure the listener declines: an ordinary error', () => {
    expect(classifyOpenFailure(chunk(), { online: true, target: targetThat(false) })).toBe('error');
  });
  it('offline chunk failure: offline, listener not asked', () => {
    expect(classifyOpenFailure(chunk(), { online: false, target: targetThat(true) })).toBe('offline');
  });
  it('a wrong password is an ordinary error', () => {
    expect(classifyOpenFailure(new WrongPasswordError(), { online: true, target: targetThat(true) })).toBe('error');
  });
});

describe('describeRunFailure', () => {
  it('names each failure for unlock and protect', () => {
    expect(describeRunFailure(new WrongPasswordError(), 'unlock', 'error', lines)).toEqual({ text: 'wrong', announcement: 'incorrect' });
    expect(describeRunFailure(new UnreadablePdfError(new Error('x')), 'unlock', 'error', lines)).toEqual({ text: 'damaged', announcement: 'damaged' });
    expect(describeRunFailure(new Error('x'), 'unlock', 'error', lines)).toEqual({ text: 'unlock failed', announcement: 'unlock failed' });
    expect(describeRunFailure(new Error('boom'), 'protect', 'error', lines)).toEqual({ text: 'protect failed', announcement: 'boom' });
    expect(describeRunFailure(new Error(''), 'protect', 'error', lines).announcement).toBe('fallback');
    expect(describeRunFailure(chunk(), 'unlock', 'offline', lines)).toEqual({ text: 'offline', announcement: 'offline' });
  });
});
