// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetPlace, readPlace, writePlace } from './readingPlace.ts';

beforeEach(() => sessionStorage.clear());

describe('the reading place kept in the tab', () => {
  it('is for a file of the same size in the same tool', () => {
    writePlace('sign', 30, { page: 4, at: 0.25 });
    expect(readPlace('sign', 30)).toEqual({ page: 4, at: 0.25 });
    expect(readPlace('redact', 30)).toBeNull();
    expect(readPlace('sign', 31)).toBeNull();
  });

  it('is one, for the document last read', () => {
    writePlace('sign', 30, { page: 4, at: 0 });
    writePlace('redact', 30, { page: 1, at: 0 });
    expect(readPlace('sign', 30)).toBeNull();
    expect(readPlace('redact', 30)).toEqual({ page: 1, at: 0 });
  });

  it('is forgotten for one tool, and stays for another', () => {
    writePlace('sign', 30, { page: 4, at: 0 });
    forgetPlace('redact');
    expect(readPlace('sign', 30)).not.toBeNull();
    forgetPlace('sign');
    expect(sessionStorage.length).toBe(0);
  });

  it.each(['not json', '{}', '{"tool":"sign","size":30,"page":-1,"at":0}', '{"tool":"sign","size":30,"page":1,"at":"a"}', 'null'])('is nothing when what is kept is %s', (kept) => {
    sessionStorage.setItem('pdkef:place', kept);
    expect(readPlace('sign', 30)).toBeNull();
  });
});
