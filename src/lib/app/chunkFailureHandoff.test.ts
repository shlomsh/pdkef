import { describe, expect, it } from 'vitest';
import { CHUNK_FAILURE_EVENT, handOffChunkFailure } from './chunkFailureHandoff.ts';

const chunkError = () => new TypeError('Failed to fetch dynamically imported module: /shared/pdf-engine.js');

// A target whose listener answers like installChunkReload: preventDefault when the page will reload.
function target(willReload: boolean) {
  const seen: unknown[] = [];
  const opens: unknown[] = [];
  const t = new EventTarget();
  t.addEventListener(CHUNK_FAILURE_EVENT, (event) => {
    seen.push((event as CustomEvent).detail.error);
    opens.push((event as CustomEvent).detail.onlyThisFileOpen);
    if (willReload) event.preventDefault();
  });
  return { t, seen, opens };
}

describe('handOffChunkFailure', () => {
  it('online, a chunk-load failure is handed to the reload path, which says it will reload', () => {
    const { t, seen } = target(true);
    const error = chunkError();
    expect(handOffChunkFailure(error, { online: true, target: t })).toBe(true);
    expect(seen).toEqual([error]);
  });
  it('a chunk-load failure wrapped as a cause is found and the original error handed over', () => {
    const { t, seen } = target(true);
    const wrapped = new Error('Unreadable PDF', { cause: chunkError() });
    expect(handOffChunkFailure(wrapped, { online: true, target: t })).toBe(true);
    expect(seen).toEqual([wrapped]);
  });
  it('when the reload path declines (loop guard, a hold), the caller is told to show its error', () => {
    const { t, seen } = target(false);
    expect(handOffChunkFailure(chunkError(), { online: true, target: t })).toBe(false);
    expect(seen).toHaveLength(1);
  });
  it('a damaged file and a password are never handed over', () => {
    const { t, seen } = target(true);
    expect(handOffChunkFailure(new Error('Invalid PDF structure'), { online: true, target: t })).toBe(false);
    expect(handOffChunkFailure(Object.assign(new Error('No password given'), { name: 'PasswordException' }), { online: true, target: t })).toBe(false);
    expect(seen).toHaveLength(0);
  });
  it('offline is left to MEM-44 and never handed over', () => {
    const { t, seen } = target(true);
    expect(handOffChunkFailure(chunkError(), { online: false, target: t })).toBe(false);
    expect(seen).toHaveLength(0);
  });
  it('says whether the failed file is the only thing open; by default it is not', () => {
    const { t, opens } = target(true);
    handOffChunkFailure(chunkError(), { online: true, target: t });
    handOffChunkFailure(chunkError(), { online: true, target: t, onlyThisFileOpen: true });
    expect(opens).toEqual([false, true]);
  });
  it('with nothing listening (no reload path installed) the caller shows its error', () => {
    expect(handOffChunkFailure(chunkError(), { online: true, target: new EventTarget() })).toBe(false);
  });
});
