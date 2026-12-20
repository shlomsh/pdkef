// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noteFileArrival } from '#lib/handoff/fileArrival.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { goneCauseOf, reportSourceFileGone } from './sourceFileGone.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

describe('goneCauseOf', () => {
  it('names the two reads a browser refuses for a file that moved or changed, and nothing else', () => {
    expect(goneCauseOf(new DOMException('x', 'NotFoundError'))).toBe('not_found');
    expect(goneCauseOf(new DOMException('x', 'NotReadableError'))).toBe('not_readable');
    expect(goneCauseOf(new TypeError('x'))).toBeNull();
    expect(goneCauseOf(null)).toBeNull();
  });
});

// oxlint-disable-next-line landmines/no-test-doubles -- Forced: a file the browser refuses to read. `failures` reads fail, then it reads again.
class GoneFile extends File {
  constructor(private failures = Infinity, options: FilePropertyBag = {}) {
    super(['%PDF-'], 'secret-name.pdf', { type: 'application/pdf', ...options });
  }
  override arrayBuffer(): Promise<ArrayBuffer> {
    if (this.failures <= 0) return super.arrayBuffer();
    this.failures -= 1;
    return Promise.reject(new DOMException('x', 'NotFoundError'));
  }
  override slice(): Blob {
    return this.failures > 0 ? new GoneFile(this.failures) : super.slice(0, 1);
  }
}

describe('reportSourceFileGone', () => {
  beforeEach(() => {
    vi.mocked(reportError).mockClear();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  const gone = new DOMException('x', 'NotFoundError');
  const fine = () => new File(['%PDF-'], 'other.pdf', { type: 'application/pdf' });
  const settle = async () => {
    await drainPromises();
    await vi.advanceTimersByTimeAsync(5000);
  };
  const sent = () => diagnosisOf(vi.mocked(reportError).mock.calls[0][1]);
  const facts = () => sent()?.facts;

  it('says what was being done, which file, how many and how big, never the name', async () => {
    const file = new GoneFile();
    void reportSourceFileGone(gone, file, [fine(), fine(), file], 'build'); // reason: the test waits for the report itself
    await settle();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0][2]).toBe('merge_source_gone');
    expect(facts()).toMatchObject({ cause: 'not_found', doing: 'build', file_index: 2, files: 3, bytes: 'under_1mb', kind: 'pdf' });
    expect(JSON.stringify(sent())).not.toContain('secret-name');
  });

  it.each([
    [1, { again: 'ok' }],
    [2, { again: 'not_found', again_later: 'ok' }],
    [Infinity, { again: 'not_found', again_later: 'not_found' }],
  ])('says whether the file came back: %s failed reads after the first', async (failures, expected) => {
    const file = new GoneFile(failures - 1);
    void reportSourceFileGone(gone, file, [file], 'inspect'); // reason: the test waits for the report itself
    await settle();
    expect(facts()).toMatchObject(expected);
    if (failures === 1) expect(facts()).not.toHaveProperty('again_later');
  });

  it.each([
    ['none', () => []],
    ['all_ok', () => [fine(), fine()]],
    ['some_gone', () => [fine(), new GoneFile()]],
    ['all_gone', () => [new GoneFile(), new GoneFile()]],
  ])('says whether the other files can still be read: %s', async (others, make) => {
    const file = new GoneFile();
    void reportSourceFileGone(gone, file, [file, ...make()], 'inspect'); // reason: the test waits for the report itself
    await settle();
    expect(facts()).toMatchObject({ others });
  });

  it('says how the file arrived and how long ago, and that it does not know when nothing noted it', async () => {
    const file = new GoneFile();
    noteFileArrival([file], 'pick');
    await vi.advanceTimersByTimeAsync(40);
    void reportSourceFileGone(gone, file, [file], 'inspect'); // reason: the test waits for the report itself
    await settle();
    expect(facts()).toMatchObject({ arrived_by: 'pick', since_added_ms: 40 });

    vi.mocked(reportError).mockClear();
    const unnoted = new GoneFile();
    void reportSourceFileGone(gone, unnoted, [unnoted], 'inspect'); // reason: the test waits for the report itself
    await settle();
    expect(facts()).toMatchObject({ arrived_by: 'unknown' });
    expect(facts()).not.toHaveProperty('since_added_ms');
  });

  it.each([
    ['just_now', 5_000],
    ['today', 3_600_000],
    ['this_month', 5 * 86_400_000],
    ['older', 90 * 86_400_000],
  ])('says roughly when the file was last changed, never the time itself: %s', async (modified, ago) => {
    const at = Date.now() - ago;
    const file = new GoneFile(Infinity, { lastModified: at });
    void reportSourceFileGone(gone, file, [file], 'inspect'); // reason: the test waits for the report itself
    await settle();
    expect(facts()).toMatchObject({ modified });
    expect(JSON.stringify(sent())).not.toContain(String(at));
  });

  it('keeps every fact: a report holds twelve at most', async () => {
    const file = new GoneFile();
    noteFileArrival([file], 'drop');
    void reportSourceFileGone(gone, file, [file, fine()], 'autosave'); // reason: the test waits for the report itself
    await settle();
    expect(Object.keys(facts() ?? {}).sort()).toEqual([
      'again', 'again_later', 'arrived_by', 'bytes', 'cause', 'doing', 'file_index', 'files', 'kind', 'modified', 'others', 'since_added_ms',
    ]);
  });

  it('a read that never answers still gets its report', async () => {
    const file = new GoneFile();
    file.arrayBuffer = () => new Promise(() => {});
    void reportSourceFileGone(gone, file, [file], 'inspect'); // reason: the test waits for the report itself
    await settle();
    await settle();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(facts()).toMatchObject({ again: 'no_answer' });
  });

  it('reports at once when the person leaves the page before the second look', async () => {
    const file = new GoneFile();
    void reportSourceFileGone(gone, file, [file], 'inspect'); // reason: the test waits for the report itself
    await drainPromises();
    expect(reportError).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pagehide'));
    await drainPromises();
    expect(reportError).toHaveBeenCalledTimes(1);
    await settle();
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('reports nothing for a read failure that is not a gone file', async () => {
    void reportSourceFileGone(new TypeError('x'), fine(), [fine()], 'inspect'); // reason: the test waits for the report itself
    await settle();
    expect(reportError).not.toHaveBeenCalled();
  });
});
