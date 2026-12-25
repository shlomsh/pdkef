import { describe, expect, it } from 'vitest';
import { downloadableBlob } from './downloadableBlob.ts';

const webkit = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) ' + webkit;
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' + webkit + ' Version/17.5 Safari/605.1.15';

const iPhoneSafari = { platform: 'iPhone', userAgent: `${iPhone} Version/17.5 Mobile/15E148 Safari/604.1`, maxTouchPoints: 5 };
const iPadSafari = { platform: 'MacIntel', userAgent: mac, maxTouchPoints: 5 };
// From the Home Screen icon the user agent has no "Version/" and no "Safari/"; only `standalone` sets it apart.
const iPhoneApp = { platform: 'iPhone', userAgent: `${iPhone} Mobile/15E148`, maxTouchPoints: 5, standalone: true };
const iPadApp = { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' + webkit, maxTouchPoints: 5, standalone: true };
const untouched = {
  'Mac Safari': { platform: 'MacIntel', userAgent: mac, maxTouchPoints: 0 },
  'iPhone Chrome': { platform: 'iPhone', userAgent: `${iPhone} CriOS/126.0 Mobile/15E148 Safari/604.1`, maxTouchPoints: 5 },
  'an in-app browser': { platform: 'iPhone', userAgent: `${iPhone} Mobile/15E148 Instagram 330.0`, maxTouchPoints: 5, standalone: false },
  'an app with a bare web view': { platform: 'iPhone', userAgent: `${iPhone} Mobile/15E148`, maxTouchPoints: 5 },
  'desktop Chrome': { platform: 'Win32', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', maxTouchPoints: 0 },
};

const blobOf = (type: string) => new Blob(['%PDF-1.4'], { type });

describe('downloadableBlob', () => {
  it.each([
    ['iPhone Safari', iPhoneSafari], ['iPad Safari', iPadSafari],
    ['the iPhone Home Screen app', iPhoneApp], ['the iPad Home Screen app', iPadApp],
  ])('types a PDF as a plain download in %s, same bytes', async (_name, nav) => {
    for (const type of ['application/pdf', 'application/pdf;charset=x']) {
      const source = blobOf(type);
      const result = downloadableBlob(source, nav);
      expect(result.type).toBe('application/octet-stream');
      expect(result.size).toBe(source.size);
      expect(new Uint8Array(await result.arrayBuffer())).toEqual(new Uint8Array(await source.arrayBuffer()));
    }
  });

  it.each(['image/png', 'application/zip'])('leaves %s alone in iPhone Safari', (type) => {
    const source = blobOf(type);
    expect(downloadableBlob(source, iPhoneSafari)).toBe(source);
  });

  it.each(Object.entries(untouched))('leaves a PDF alone in %s', (_name, nav) => {
    const source = blobOf('application/pdf');
    expect(downloadableBlob(source, nav)).toBe(source);
  });
});
