import { beforeEach, describe, expect, it, vi } from 'vitest';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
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

describe('reportSourceFileGone', () => {
  beforeEach(() => vi.mocked(reportError).mockClear());

  it('reports the cause, the index, the file count and the size, never the name', () => {
    reportSourceFileGone(new DOMException('x', 'NotFoundError'), new File(['abcd'], 'secret-name.pdf'), 2, 5);
    expect(reportError).toHaveBeenCalledTimes(1);
    const [, err, step] = vi.mocked(reportError).mock.calls[0];
    expect(step).toBe('merge_source_gone');
    expect(diagnosisOf(err)?.facts).toMatchObject({ cause: 'not_found', file_index: 2, files: 5, bytes: 'under_1mb' });
    expect(JSON.stringify(diagnosisOf(err))).not.toContain('secret-name');
  });

  it('reports nothing for a read failure that is not a gone file', () => {
    reportSourceFileGone(new TypeError('x'), new File(['x'], 'a.pdf'), 0, 1);
    expect(reportError).not.toHaveBeenCalled();
  });
});
