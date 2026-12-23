// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

/** A fresh module, since the guard remembers the last download for the life of the page. */
async function load(production: boolean) {
  vi.resetModules();
  vi.stubEnv('PROD', production);
  const { reportError } = await import('#lib/telemetry/errorReport.ts');
  vi.mocked(reportError).mockClear();
  return { ...(await import('./onePerTap.ts')), reportError: vi.mocked(reportError) };
}
const tap = () => document.body.click();
/** A download as the tools start one: the click of a link in the page, which must not count as a tap. */
const start = vi.fn(() => {
  const link = document.createElement('a');
  document.body.append(link);
  link.click();
});

describe('downloadOnThisTap', () => {
  beforeEach(() => { document.body.innerHTML = ''; start.mockClear(); });
  afterEach(() => vi.unstubAllEnvs());

  it('lets every tap start one download', async () => {
    const { downloadOnThisTap, reportError } = await load(false);
    tap();
    downloadOnThisTap(start);
    tap();
    downloadOnThisTap(start);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('fails a test that starts a second download with no tap in between', async () => {
    const { downloadOnThisTap } = await load(false);
    tap();
    downloadOnThisTap(start);
    expect(() => downloadOnThisTap(start)).toThrow('second download');
  });

  it('on the live site reports it and never stops the download', async () => {
    const { downloadOnThisTap, reportError } = await load(true);
    tap();
    downloadOnThisTap(start);
    expect(() => downloadOnThisTap(start)).not.toThrow();
    expect(start).toHaveBeenCalledTimes(2);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(reportError.mock.calls[0]).toMatchObject(['pdf_tool_run', { name: 'SecondDownloadInOneTap' }, 'second_download']);
  });
});
