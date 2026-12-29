// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { toCapture } from '#lib/telemetry/analyticsSink.ts';
import { showTranslatedCopyNotice, translatedCopyScript } from './translatedCopy.ts';

const page = (lang: string) => {
  document.documentElement.lang = lang;
  document.body.innerHTML = '<header>PDkef</header><astro-island></astro-island><astro-island></astro-island>';
};
const visit = (hostname: string, pathname = '/redact/', search = '') => showTranslatedCopyNotice(document, { hostname, pathname, search });
const hasVersion = (lang: string, path: string) =>
  document.head.insertAdjacentHTML('beforeend', `<link rel="alternate" hreflang="${lang}" href="https://pdkef.com${path}">`);
const link = () => document.querySelector('[role="alert"] a')!.getAttribute('href');
const islands = () => [...document.querySelectorAll<HTMLElement>('astro-island')];

describe('the notice on a Google Translate copy', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    page('en');
  });

  it.each([['id', 'id', 'Google Terjemahan'], ['iw', 'he', 'לא עובד']])(
    'links to the page in the language asked of Google, %s', (asked, lang, words) => {
      hasVersion(lang, `/${lang}/redact/`);
      visit('pdkef-com.translate.goog', '/redact/', `?_x_tr_sl=en&_x_tr_tl=${asked}`);
      expect(link()).toBe(`https://pdkef.com/${lang}/redact/`);
      expect(document.querySelector('[role="alert"]')!.textContent).toContain(words);
    });

  it.each(['tr', 'constructor', '"]'])('stays on the same page for a language we have no version of, %s', (asked) => {
    hasVersion('id', '/id/redact/');
    visit('pdkef-com.translate.goog', '/redact/', `?_x_tr_tl=${encodeURIComponent(asked)}`);
    expect(link()).toBe('https://pdkef.com/redact/');
    expect(document.querySelector('[role="alert"]')!.textContent).toContain('This tool');
  });

  it('says the tool does not work there, hides the tool and links to the real page', () => {
    visit('pdkef-com.translate.goog');
    const notice = document.querySelector('[role="alert"]')!;
    expect(document.body.firstElementChild).toBe(notice);
    expect(notice.textContent).toContain("This tool doesn't work inside Google Translate.");
    expect(notice.querySelector('a')!.getAttribute('href')).toBe('https://pdkef.com/redact/');
    // One tap, and it looks like a button even where our stylesheets are refused.
    expect(notice.querySelector('a')!.style.display).toBe('inline-block');
    // display, not `hidden`: Astro's own style gives astro-island display: contents, which beats `hidden`.
    expect(islands().map((island) => island.style.display)).toEqual(['none', 'none']);
  });

  it.each([['he', 'Google Translate'], ['id', 'Google Terjemahan']])('speaks the page language, %s', (lang, name) => {
    page(lang);
    visit('pdkef-com.translate.goog', `/${lang}/redact/`);
    const notice = document.querySelector('[role="alert"]')!;
    expect(notice.textContent).toContain(name);
    expect(notice.textContent).not.toContain('This tool');
    expect(notice.querySelector('a')!.getAttribute('href')).toBe(`https://pdkef.com/${lang}/redact/`);
  });

  it.each(['pdkef.com', 'localhost', 'translate.goog.example.com'])('does nothing on %s', (hostname) => {
    visit(hostname);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(islands().map((island) => island.style.display)).toEqual(['', '']);
  });

  it('leaves a page with no tool alone', () => {
    document.body.innerHTML = '<p>About</p>';
    visit('pdkef-com.translate.goog', '/about/');
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('runs as the inline script the pages carry, using nothing outside itself', () => {
    const at = { hostname: 'pdkef-com.translate.goog', pathname: '/redact/', search: '' };
    new Function('document', 'location', translatedCopyScript)(document, at);
    expect(document.querySelector('[role="alert"] a')!.getAttribute('href')).toBe('https://pdkef.com/redact/');
  });
});

// Which language people ask Google to translate us into, so a new translation follows demand, not countries.
describe('the language on an event from a translated copy', () => {
  const sent = (search: string, origin = 'https://pdkef-com.translate.goog') => {
    window.history.replaceState(null, '', `/redact/${search}`);
    const ctx = { key: 'k', id: 'abc', now: new Date(0), origin, pathname: '/redact/', client: {} };
    return JSON.parse(JSON.stringify(toCapture({ name: 'tool_page_viewed', properties: {} }, ctx))).properties.tl;
  };

  it('is the language code asked for, and nothing without one', () => {
    expect(sent('?_x_tr_sl=en&_x_tr_tl=id&_x_tr_hl=id')).toBe('id');
    expect(sent('?_x_tr_tl=zh-CN')).toBe('zh');
    expect(sent('?_x_tr_tl=ceb')).toBe('ceb');
  });

  it('takes nothing else from any address', () => {
    expect(sent('?q=a+private+word')).toBeUndefined();
    expect(sent('?my_tl=pw')).toBeUndefined();
    expect(sent('?_x_tr_tl=%2Ftmp')).toBeUndefined();
    expect(sent('?_x_tr_tl=id', 'https://pdkef.com')).toBeUndefined();
  });
});
