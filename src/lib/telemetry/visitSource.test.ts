// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { languageFor, sourceFor, visitSource } from './visitSource.ts';
import { noteVisitStart } from './visitStart.ts';

const ours = (path: string) => `${location.origin}${path}`;
/** A page of ours that only notes the start, as a guide or the home page does. */
const pass = (path: string, referrer: string) => {
  history.replaceState(null, '', path);
  noteVisitStart(referrer);
};
/** A tool page, opened from `referrer`. */
const tool = (path: string, referrer: string) => {
  history.replaceState(null, '', path);
  return visitSource(referrer);
};

beforeEach(() => sessionStorage.clear());
afterEach(() => history.replaceState(null, '', '/'));

describe('how a visit began', () => {
  it('is still known in the tool a guide led to', () => {
    pass('/remove-camscanner-watermark-from-pdf/', 'https://www.google.com/');
    expect(tool('/redact/', ours('/remove-camscanner-watermark-from-pdf/'))).toMatchObject({ came_from: 'google', first_page: '/remove-camscanner-watermark-from-pdf/' });
  });

  it('begins again when the person comes back from outside', () => {
    tool('/merge/', 'https://www.google.com/');
    expect(tool('/redact/', 'https://www.reddit.com/')).toMatchObject({ came_from: 'reddit', first_page: '/redact/' });
  });

  it("does not begin again on the way back from Google's sign-in", () => {
    tool('/sign/', 'https://www.bing.com/');
    pass('/drive/', 'https://accounts.google.com/');
    expect(tool('/sign/', ours('/drive/'))).toMatchObject({ came_from: 'bing', first_page: '/sign/' });
  });

  it('is unknown in a tab opened from another PDkef tab', () => {
    expect(tool('/redact/', ours('/'))).toEqual({ came_from: 'unknown', language: 'en' });
  });

  it('never gives the address or the words searched, even where a site passes them on', () => {
    expect(tool('/redact/', 'https://www.bing.com/search?q=jane+doe+contract')).toEqual({ came_from: 'bing', first_page: '/redact/', language: 'en' });
  });

  it('leaves out a first page that is not shaped like one of ours', () => {
    expect(tool('/Jane%20Doe.pdf', '')).toEqual({ came_from: 'direct', language: 'en' });
  });

  it('is known on its first page even when the browser can keep nothing', () => {
    sessionStorage.setItem('pdkef:visit-start', JSON.stringify(['https://www.reddit.com/', '/']));
    for (let size = 4_000_000; size >= 1; size = Math.floor(size / 2)) {
      try {
        sessionStorage.setItem(`filler-${size}`, 'x'.repeat(size));
      } catch {
        // expected: full is the point
      }
    }
    expect(tool('/redact/', `https://www.google.com/${'long'.repeat(50)}`)).toMatchObject({ came_from: 'google', first_page: '/redact/' });
    expect(sessionStorage.getItem('pdkef:visit-start')).toContain('reddit');
  });

  it('calls a page we do not have by its own name, not the address typed', () => {
    document.head.innerHTML = '<link rel="canonical" href="/404/">';
    expect(tool('/jane-doe-contract', '')).toMatchObject({ first_page: '/404/' });
    document.head.innerHTML = '';
  });

  it('is unknown when what was kept is damaged', () => {
    sessionStorage.setItem('pdkef:visit-start', '{"a"');
    expect(tool('/redact/', ours('/'))).toEqual({ came_from: 'unknown', language: 'en' });
  });
});

it.each([
  ['', 'direct'],
  ['https://www.google.co.il/', 'google'],
  ['https://www.google.com.tr/', 'google'],
  ['android-app://com.google.android.googlequicksearchbox/', 'google'],
  ['android-app://com.example.private/', 'other'],
  ['https://drive.google.com/', 'google_drive'],
  ['https://docs.google.com/', 'other'],
  ['https://uk.search.yahoo.com/', 'yahoo'],
  ['https://mail.yahoo.com/', 'other'],
  ['https://search.brave.com/', 'brave'],
  ['https://yandex.com.tr/', 'yandex'],
  ['https://l.facebook.com/', 'facebook'],
  ['https://notreddit.com/', 'other'],
  ['https://reddit.example.com/', 'other'],
  ['https://chatgpt.com/', 'chatgpt'],
  ['https://gemini.google.com/app', 'gemini'],
  ['https://t.co/abc', 'x'],
  ['https://intranet.example.com/', 'other'],
  ['https://google.com.example.net/', 'other'],
  ['not an address', 'other'],
])('names %s as %s', (referrer, name) => expect(sourceFor(referrer)).toBe(name));

it.each([['en-US', 'en'], ['hi', 'hi'], ['iw-IL', 'he'], ['zh-Hant-TW', 'zh'], ['not a tag', undefined], [undefined, undefined]])(
  'reads the language of %s as %s', (tag, language) => expect(languageFor(tag)).toBe(language),
);
