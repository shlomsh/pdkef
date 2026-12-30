import { describe, expect, it } from 'vitest';
import { iosVersion } from './iosVersion.ts';

const WEBKIT = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const iphone = (os: string, rest: string) => ({ platform: 'iPhone', maxTouchPoints: 5, userAgent: `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) ${WEBKIT} ${rest}` });
const mac = (maxTouchPoints: number, rest: string) => ({ platform: 'MacIntel', maxTouchPoints, userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${WEBKIT} ${rest}` });

describe('iosVersion', () => {
  it.each([
    ['Safari before the freeze', iphone('18_3_1', 'Version/18.3 Mobile/15E148 Safari/604.1'), '18.3'],
    ['Safari since iOS 26, whose system number is frozen', iphone('18_7', 'Version/26.2 Mobile/15E148 Safari/604.1'), '26.2'],
    ['a Safari one step behind its system', iphone('16_7_10', 'Version/16.6 Mobile/15E148 Safari/604.1'), '16.7'],
    ['two digits after the point', iphone('18_10', 'Version/18.9 Mobile/15E148 Safari/604.1'), '18.10'],
    ['Chrome on an iPhone', iphone('26_0_0', 'CriOS/140.0.7339.122 Mobile/15E148 Safari/604.1'), '26.0'],
    ['a page inside another app', iphone('17_5', 'Mobile/15E148'), '17.5'],
    ['an iPad that calls itself a Mac', mac(5, 'Version/26.0 Safari/605.1.15'), '26.0'],
    ['Chrome on an iPad that calls itself a Mac, which gives no version', mac(5, 'CriOS/140.0.7339.122 Safari/605.1.15'), undefined],
    ['a real Mac', mac(0, 'Version/18.3 Safari/605.1.15'), undefined],
    ['Android', { userAgent: 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Version/4.0 Chrome/155.0.0.0 Mobile Safari/537.36' }, undefined],
    ['no user agent', { platform: 'iPhone' }, undefined],
  ])('%s', (_, nav, version) => {
    expect(iosVersion(nav)).toBe(version);
  });
});
