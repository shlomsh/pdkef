import { describe, expect, it } from 'vitest';
import { deadEndPage } from './toolPath.ts';

describe('deadEndPage (PDK-287)', () => {
  it.each([
    ['/', 'home'],
    ['/he/', 'home'],
    ['/fil/', 'home'],
    ['/prs-af/', 'home'],
    ['/sign/', 'sign'],
    ['/he/sign/', 'sign'],
    ['/rotate-pdf/', 'edit-pdf'],
    ['/faq/', 'other'],
    ['/how-to-sign-a-pdf-on-mac/', 'other'],
    ['/a/b/c/', 'other'],
    ['/Jane-Doe-contract.pdf', 'other'],
  ])('%s is %s', (path, page) => {
    expect(deadEndPage(path)).toBe(page);
  });
});
