import { describe, expect, it } from 'vitest';
import { offlineHint } from './offlineHint';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';

describe('where the real switch is', () => {
  it.each([
    ['a Mac', MAC, 0, 'top right of your screen'],
    ['Windows', WINDOWS, 0, 'bottom right of your screen'],
    ['a Windows laptop with a touch screen', WINDOWS, 10, 'bottom right of your screen'],
    ['an iPhone', IPHONE, 5, 'Control Center'],
    ['an iPad, which calls itself a Mac', MAC, 5, 'Control Center'],
    ['Android', ANDROID, 5, 'Swipe down'],
    ['Linux', LINUX, 0, 'system menu'],
  ])('on %s', (_name, userAgent, maxTouchPoints, where) => {
    const hint = offlineHint({ userAgent, maxTouchPoints });
    expect(hint).toMatch(/^This one's yours to flip\.\n/);
    expect(hint).toContain(where);
  });
});
