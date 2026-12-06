// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isOfflineFallback, showOfflineNotice, startOfflineNotice } from './offlineNotice';

describe('isOfflineFallback', () => {
  it('is true offline when the page served is the canonical one of another path', () => {
    expect(isOfflineFallback({ online: false, pathname: '/scan/', canonical: 'https://pdkef.com/' })).toBe(true);
  });
  it('is false online, on its own path, or with no canonical', () => {
    expect(isOfflineFallback({ online: true, pathname: '/scan/', canonical: 'https://pdkef.com/' })).toBe(false);
    expect(isOfflineFallback({ online: false, pathname: '/', canonical: 'https://pdkef.com/' })).toBe(false);
    expect(isOfflineFallback({ online: false, pathname: '/scan/', canonical: null })).toBe(false);
  });
  it('treats a missing trailing slash as the same page', () => {
    expect(isOfflineFallback({ online: false, pathname: '/he', canonical: 'https://pdkef.com/he/' })).toBe(false);
  });
});

describe('showOfflineNotice', () => {
  it('unhides the notice element', () => {
    document.body.innerHTML = '<p data-offline-notice hidden></p>';
    showOfflineNotice(document);
    expect(document.querySelector('[data-offline-notice]')!.hasAttribute('hidden')).toBe(false);
  });
});

describe('startOfflineNotice', () => {
  it('hides the notice again when its close button is pressed', () => {
    document.head.innerHTML = '<link rel="canonical" href="https://pdkef.com/">';
    document.body.innerHTML = '<div data-offline-notice hidden><button data-offline-notice-dismiss></button></div>';
    const win = { navigator: { onLine: false }, location: { pathname: '/scan-to-pdf/' } } as unknown as Window;
    startOfflineNotice(document, win);
    const notice = document.querySelector('[data-offline-notice]')!;
    expect(notice.hasAttribute('hidden')).toBe(false);
    document.querySelector<HTMLButtonElement>('[data-offline-notice-dismiss]')!.click();
    expect(notice.hasAttribute('hidden')).toBe(true);
  });
});
