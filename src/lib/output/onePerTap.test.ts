// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError } from '../telemetry/errorReport.ts';
import { downloadOnThisTap } from './onePerTap.ts';

vi.mock('../telemetry/errorReport.ts', { spy: true });

const tap = () => document.body.click();
let started = 0;
/** A download as the tools start one: the click of a link in the page, which must not count as a tap. */
const start = () => {
  started += 1;
  const link = document.createElement('a');
  document.body.append(link);
  link.click();
};

describe('downloadOnThisTap', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    started = 0;
    vi.mocked(reportError).mockClear();
    tap();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('lets every tap start one download', () => {
    downloadOnThisTap(start);
    tap();
    downloadOnThisTap(start);
    expect(started).toBe(2);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('fails a test that starts a second download with no tap in between', () => {
    downloadOnThisTap(start);
    expect(() => downloadOnThisTap(start)).toThrow('second download');
    expect(started).toBe(1);
  });

  it('on the live site reports it and never stops the download', () => {
    vi.stubEnv('PROD', true);
    downloadOnThisTap(start);
    expect(() => downloadOnThisTap(start)).not.toThrow();
    expect(started).toBe(2);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]).toMatchObject(['pdf_tool_run', { name: 'SecondDownloadInOneTap' }, 'second_download']);
  });
});
