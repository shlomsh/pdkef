// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pageFacts } from './pageFacts.ts';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/155.0.0.0 Mobile Safari/537.36';
const HEADLESS = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/156.0.0.0 Safari/537.36';

// oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has one user agent
const as = (ua: string) => vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua);
afterEach(() => { vi.restoreAllMocks(); });

describe('pageFacts', () => {
  it('a phone Safari: versions, and neither automated nor inside an app', () => {
    as(IPHONE);
    const facts = pageFacts();
    expect(facts).toMatchObject({ browser_version: 26, os_version: '26', visible: true, online: true });
    expect(facts).not.toHaveProperty('automated');
    expect(facts).not.toHaveProperty('in_app');
  });
  it('an Android WebView is inside an app, with its Chromium version', () => {
    as(WEBVIEW);
    const facts = pageFacts();
    expect(facts).toMatchObject({ in_app: true, browser_version: 155 });
    expect(facts).not.toHaveProperty('os_version');
  });
  it('a headless browser is automated', () => {
    as(HEADLESS);
    expect(pageFacts()).toMatchObject({ automated: true });
  });
  it('a reader that throws costs only its own fact', () => {
    as(IPHONE);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser refusing one property cannot be produced on cue
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => { throw new Error('refused'); });
    const facts = pageFacts();
    expect(facts).not.toHaveProperty('visible');
    expect(facts).toMatchObject({ browser_version: 26, online: true });
  });
});
