// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepUnsent, MAX_UNSENT_CHARS, takeUnsent } from './unsentEvents.ts';

const event = (name: string, timestamp: string) => ({ event: name, timestamp });

describe('unsent events', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-08T04:00:00.000Z'));
  });
  afterEach(() => vi.useRealTimers());
  const names = () => takeUnsent().map((e) => e.event);

  it('gives back what was kept, oldest first, and only once', () => {
    keepUnsent(event('a', '2026-01-08T03:00:00.000Z'));
    keepUnsent(event('b', '2026-01-08T03:01:00.000Z'));
    expect(takeUnsent()).toEqual([event('a', '2026-01-08T03:00:00.000Z'), event('b', '2026-01-08T03:01:00.000Z')]);
    expect(takeUnsent()).toEqual([]);
    expect(localStorage).toHaveLength(0);
  });

  it('drops an event over a week old, and keeps a younger one', () => {
    keepUnsent(event('old', '2026-01-01T03:59:59.000Z'));
    keepUnsent(event('young', '2026-01-01T04:00:01.000Z'));
    expect(names()).toEqual(['young']);
  });

  it('never gives back an event dated in the future', () => {
    keepUnsent(event('ahead', '2026-01-08T04:00:01.000Z'));
    keepUnsent(event('a', '2026-01-08T03:00:00.000Z'));
    expect(names()).toEqual(['a']);
  });

  it('keeps newer events when a backdated one is added', () => {
    keepUnsent(event('newer', '2026-01-08T03:00:00.000Z'));
    keepUnsent(event('backdated', '2026-01-07T03:00:00.000Z'));
    expect(names()).toEqual(['newer', 'backdated']);
  });

  it('turns away what does not fit, and says so', () => {
    const big = { ...event('big', '2026-01-08T03:00:00.000Z'), text: 'x'.repeat(MAX_UNSENT_CHARS) };
    expect(keepUnsent(event('a', '2026-01-08T03:00:00.000Z'))).toBe(true);
    expect(keepUnsent(big)).toBe(false);
    expect(takeUnsent().map((e) => e.event)).toEqual(['a']);
  });

  it.each(['not json', '{"a":1}', '[1,null,{"event":"x"}]'])('reads a damaged list as empty: %s', (stored) => {
    keepUnsent(event('a', '2026-01-08T03:00:00.000Z'));
    localStorage.setItem(localStorage.key(0)!, stored);
    expect(takeUnsent()).toEqual([]);
  });
});
