import { describe, expect, it } from 'vitest';
import { getAppUpdateMessages } from './appUpdateMessages';

describe('getAppUpdateMessages', () => {
  it('gives Hebrew and Indonesian pages their own update line, English everywhere else', () => {
    const english = getAppUpdateMessages('en');
    expect(getAppUpdateMessages('he').dismiss).not.toBe(english.dismiss);
    expect(getAppUpdateMessages('id').dismiss).toBe('Sembunyikan sampai halaman berikutnya');
    expect(getAppUpdateMessages('id-ID').dismiss).toBe('Sembunyikan sampai halaman berikutnya');
    expect(getAppUpdateMessages('it').dismiss).toBe(english.dismiss);
  });
});
