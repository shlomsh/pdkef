import { describe, expect, it } from 'vitest';
import { isTestTraffic } from './testTraffic.ts';

describe('isTestTraffic', () => {
  it.each(['pdkef-abc123-team.vercel.app', 'pdkef.vercel.app'])('a build opened at its own address is ours: %s', (hostname) => {
    expect(isTestTraffic({ hostname, webdriver: false })).toBe(true);
  });
  it('an automated browser is ours, on the live site too', () => {
    expect(isTestTraffic({ hostname: 'pdkef.com', webdriver: true })).toBe(true);
  });
  it.each(['pdkef.com', 'www.pdkef.com', 'pdkef-com.translate.goog', 'vercel.app.example.com', undefined])('a person is not: %s', (hostname) => {
    expect(isTestTraffic({ hostname, webdriver: false })).toBe(false);
    expect(isTestTraffic({ hostname, webdriver: undefined })).toBe(false);
  });
});
