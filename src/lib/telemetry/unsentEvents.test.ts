// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { keepUnsent, MAX_UNSENT_CHARS, takeUnsent } from './unsentEvents.ts';

const at = (iso: string) => new Date(iso);
const event = (name: string, timestamp: string) => ({ event: name, timestamp });

describe('unsent events', () => {
  beforeEach(() => localStorage.clear());

  it('gives back what was kept, oldest first, and only once', () => {
    keepUnsent(event('a', '2026-01-02T03:00:00.000Z'));
    keepUnsent(event('b', '2026-01-02T03:01:00.000Z'));
    const now = at('2026-01-02T04:00:00.000Z');
    expect(takeUnsent(now)).toEqual([event('a', '2026-01-02T03:00:00.000Z'), event('b', '2026-01-02T03:01:00.000Z')]);
    expect(takeUnsent(now)).toEqual([]);
    expect(localStorage).toHaveLength(0);
  });

  it('drops an event a day old, and keeps a younger one', () => {
    keepUnsent(event('old', '2026-01-01T03:59:59.000Z'));
    keepUnsent(event('young', '2026-01-01T04:00:01.000Z'));
    expect(takeUnsent(at('2026-01-02T04:00:00.000Z')).map((e) => e.event)).toEqual(['young']);
  });

  it('turns away what does not fit, and says so', () => {
    const big = { ...event('big', '2026-01-02T03:00:00.000Z'), text: 'x'.repeat(MAX_UNSENT_CHARS) };
    expect(keepUnsent(event('a', '2026-01-02T03:00:00.000Z'))).toBe(true);
    expect(keepUnsent(big)).toBe(false);
    expect(takeUnsent(at('2026-01-02T04:00:00.000Z')).map((e) => e.event)).toEqual(['a']);
  });

  it.each(['not json', '{"a":1}', '[1,null,{"event":"x"}]'])('reads a damaged list as empty: %s', (stored) => {
    keepUnsent(event('a', '2026-01-02T03:00:00.000Z'));
    localStorage.setItem(localStorage.key(0)!, stored);
    expect(takeUnsent(at('2026-01-02T04:00:00.000Z'))).toEqual([]);
  });
});
