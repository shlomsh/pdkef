import { describe, expect, it, vi } from 'vitest';
import { onReportedError } from '#lib/telemetry/errorReport.ts';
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

  it('reports a share that failed by name, and not a cancel or a refusal', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the function logs the failure by design, and the suite fails on a console error
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reported: string[] = [];
    const stop = onReportedError((error) => reported.push((error as Error).name));
    announceShareResult({ status: 'canceled' }, vi.fn());
    announceShareResult({ status: 'error', error: new TypeError('no') }, vi.fn());
    stop();
    expect(reported).toEqual(['RedactShareCodeBroke']);
    vi.restoreAllMocks();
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
