import { describe, expect, it } from 'vitest';
import { offlineHint } from './offlineHint';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/26.0 Safari/605.1.15';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';
const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36';

// The switch on the page is a Wi-Fi one for a mouse and airplane mode for a finger, and the hint names the same.
describe('where the real switch is', () => {
  it.each([
    ['a Mac', MAC, 0, true, 'Your Wi-Fi is at the top right of your screen.'],
    ['Windows', WINDOWS, 0, true, 'Your Wi-Fi is at the bottom right of your screen.'],
    ['a Windows tablet', WINDOWS, 10, false, 'Airplane mode is at the bottom right of your screen.'],
    ['an iPhone', IPHONE, 5, false, 'Airplane mode is in your Control Center.'],
    ['an iPad, which calls itself a Mac', MAC, 5, false, 'Airplane mode is in your Control Center.'],
    ['an iPad with a trackpad', MAC, 5, true, 'Your Wi-Fi is in your Control Center.'],
    ['Android', ANDROID, 5, false, 'Swipe down from the top of your screen.'],
    ['Linux', LINUX, 0, true, 'Your Wi-Fi is in your system menu.'],
  ])('on %s', (_name, userAgent, maxTouchPoints, mouse, where) => {
    expect(offlineHint({ userAgent, maxTouchPoints }, mouse)).toBe(`This one's yours to flip.\n${where}`);
  });
});
