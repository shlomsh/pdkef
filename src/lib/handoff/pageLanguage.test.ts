// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { hrefInPageLanguage, linkInPageLanguage } from './pageLanguage.ts';

describe('hrefInPageLanguage', () => {
  afterEach(() => { document.body.innerHTML = ''; });
  const page = (hrefs: Record<string, string>) => {
    const stage = document.createElement('div');
    stage.setAttribute('data-handoff-hrefs', JSON.stringify(hrefs));
    document.body.append(stage);
  };

  it('goes to the page\'s own language where one is published, query kept', () => {
    page({ '/unlock/': '/he/unlock/' });
    expect(hrefInPageLanguage('/unlock/')).toBe('/he/unlock/');
    expect(hrefInPageLanguage('/unlock/?a=1')).toBe('/he/unlock/?a=1');
  });

  it('leaves an unlisted route, and every English page, alone', () => {
    expect(hrefInPageLanguage('/unlock/')).toBe('/unlock/');
    page({ '/sign/': '/he/sign/' });
    expect(hrefInPageLanguage('/unlock/')).toBe('/unlock/');
  });

  it('a plain link goes to the English page offline, where the language page may not be on the device', () => {
    page({ '/unlock/': '/he/unlock/' });
    expect(linkInPageLanguage('/unlock/')).toBe('/he/unlock/');
    expect(linkInPageLanguage('/unlock/', true)).toBe('/unlock/');
  });
});
