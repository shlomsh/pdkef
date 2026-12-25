import { describe, expect, it, vi } from 'vitest';
import { buildFailureReport } from './buildFailureReport.ts';
import { reportError } from '../telemetry/errorReport.ts';
import { documentFailed } from '../telemetry/failed.ts';

vi.mock('../telemetry/errorReport.ts', { spy: true });

describe('buildFailureReport (PDK-168)', () => {
  it('hands usePreparedOutput the facts and reports the wrapped failure under the step', () => {
    const facts = () => ({ bytes: 10, pages: 2 });
    const report = buildFailureReport('pdf_tool_run', 'prepare_split', facts);
    expect(report.facts).toBe(facts);
    const raw = new Error('raw');
    const wrapped = documentFailed('SplitBuild', raw, { bytes: 10, pages: 2 });
    report.onBuildError(raw, wrapped);
    expect(reportError).toHaveBeenCalledWith('pdf_tool_run', wrapped, 'prepare_split');
  });
});
