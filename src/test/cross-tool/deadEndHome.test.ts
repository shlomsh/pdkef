import { describe, expect, it } from 'vitest';
import { documentationLocales } from '../../i18n/documentationLocales.ts';
import { deadEndPage } from '#lib/app/toolPath.ts';

// PDK-287: lib may not import i18n, so the home-page pattern in toolPath.ts is held to the locale list here.
describe('offline_dead_end home pages', () => {
  it('reads every language\'s home page as home', () => {
    for (const { prefix } of documentationLocales) expect(deadEndPage(prefix ? `/${prefix}/` : '/'), prefix).toBe('home');
  });
});
