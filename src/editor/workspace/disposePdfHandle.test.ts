import { describe, expect, it } from 'vitest';
import { disposePdfHandle } from './disposePdfHandle.ts';

describe('disposePdfHandle', () => {
  it('destroys the handle itself, and a rejection from doing so goes nowhere', async () => {
    const handle = { gone: false, destroy() { this.gone = true; return Promise.reject(new Error('Worker was destroyed')); } };
    disposePdfHandle(handle);
    expect(handle.gone).toBe(true);
    await Promise.resolve(); // an unhandled rejection would fail the run
  });

  it.each([null, undefined, 'task', {}])('leaves %j alone', (handle) => {
    expect(() => disposePdfHandle(handle)).not.toThrow();
  });
});
