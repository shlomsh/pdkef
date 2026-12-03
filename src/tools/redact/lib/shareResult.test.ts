import { describe, expect, it, vi } from 'vitest';
import { englishRedactMessages as t } from '../messages.ts';
import { announceShareResult } from './shareResult.ts';

describe('announceShareResult', () => {
  it('says each answer of the share sheet', () => {
    const say = vi.fn();
    const error = vi.spyOn(console, 'error');
    announceShareResult({ status: 'shared' }, say);
    announceShareResult({ status: 'canceled' }, say);
    announceShareResult({ status: 'error', error: new Error('no') }, say);
    expect(say.mock.calls.map(([text]) => text)).toEqual([t.shared, t.shareCanceled, t.shareError]);
    expect(error.mock.calls).toEqual([[expect.objectContaining({ message: 'no' })]]);
    error.mockRestore();
  });

  it('says nothing when there was nothing to share', () => {
    const say = vi.fn();
    announceShareResult({ status: 'unavailable' }, say);
    expect(say).not.toHaveBeenCalled();
  });

  it('says the picture line for a canceled share of a picture', () => {
    const say = vi.fn();
    announceShareResult({ status: 'canceled' }, say, t.picture);
    expect(say).toHaveBeenCalledWith(t.picture.shareCanceled);
    expect(t.picture.shareCanceled).toContain('picture');
  });
});
