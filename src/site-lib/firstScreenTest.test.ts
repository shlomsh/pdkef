import { describe, expect, it } from 'vitest';
import { FIRST_SCREENS, firstScreenScript, pickFirstScreen } from './firstScreenTest.ts';

/** One browser opening the page, with what it kept from before. */
function visit({ search = '', kept = new Map<string, string>(), byte = 0, blocked = false, webdriver = false, running = true } = {}) {
  let shown: string | null = null;
  const sent: string[] = [];
  const win = {
    document: { documentElement: { setAttribute: (_: string, value: string) => { shown = value; } } },
    location: { search },
    navigator: { webdriver, sendBeacon: (url: string) => sent.push(url) > 0 },
    crypto: { getRandomValues: (bytes: Uint8Array) => bytes.fill(byte) },
    localStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => { if (blocked) throw new Error('QuotaExceededError'); kept.set(key, value); },
    },
  } as unknown as Window;
  pickFirstScreen(win, FIRST_SCREENS, running);
  win.navigator.sendBeacon('x');
  return { shown, kept, sends: sent.length > 0 };
}

describe('pickFirstScreen', () => {
  it('splits browsers evenly, and a browser keeps its screen', () => {
    const all = Array.from({ length: 256 }, (_, byte) => visit({ byte }).shown);
    expect(all.filter((screen) => screen === 'device')).toHaveLength(128);
    const first = visit({ byte: 1 });
    expect(first).toMatchObject({ shown: 'device', sends: true });
    expect(visit({ byte: 0, kept: first.kept }).shown).toBe('device');
  });

  it('leaves out a browser that keeps nothing, and automation', () => {
    expect(visit({ byte: 1, blocked: true }).shown).toBeNull();
    expect(visit({ byte: 1, webdriver: true }).shown).toBeNull();
  });

  it('shows the one the address asks for, keeping and sending nothing, before the test and during it', () => {
    for (const running of [false, true]) {
      const look = visit({ search: '?first-screen=device', running });
      expect(look).toMatchObject({ shown: 'device', sends: false });
      expect(look.kept.size).toBe(0);
    }
    expect(visit({ search: '?first-screen=nope', running: false })).toMatchObject({ shown: null, sends: true });
  });

  it('splits nobody before the test starts', () => {
    expect(visit({ byte: 1, running: false })).toMatchObject({ shown: null, sends: true });
  });

  it('ships whole: the script runs with nothing of this module in reach', () => {
    expect(() => new Function('window', firstScreenScript)({ location: { search: '' }, navigator: {} })).not.toThrow();
  });
});
