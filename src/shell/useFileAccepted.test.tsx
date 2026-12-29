import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportToolLifecycleEvent, resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
import { FILE_OPENED_EVENT, FILE_OPENED_KEY } from '#lib/appUpdate/engagement.ts';
import { reportDocumentOpened } from '#lib/telemetry/browserTrail.ts';
import { recordEnvironment } from '#lib/telemetry/environmentSteps.ts';
import { useFileAccepted } from './useFileAccepted.ts';

vi.mock('#lib/telemetry/productAnalytics.ts', { spy: true });
vi.mock('#lib/telemetry/browserTrail.ts', { spy: true });
vi.mock('#lib/telemetry/environmentSteps.ts', { spy: true });

type Props = Parameters<typeof useFileAccepted>[0];

let host: HTMLDivElement;

function Probe(props: Props) {
  useFileAccepted(props);
  return null;
}

const mount = (props: Props) => act(() => { render(<Probe {...props} />, host); });
const pdf = (name: string) => new File([''], name, { type: 'application/pdf' });

// The real engagement module runs: marking a file opened is what it leaves in storage and the event it tells the page.
const opened = () => localStorage.getItem(FILE_OPENED_KEY) === '1';
let announced = 0;
const onOpened = () => { announced += 1; };

describe('useFileAccepted', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetUsageEventsForTests();
    localStorage.clear();
    announced = 0;
    window.addEventListener(FILE_OPENED_EVENT, onOpened);
    host = document.createElement('div');
  });
  afterEach(() => {
    render(null, host);
    window.removeEventListener(FILE_OPENED_EVENT, onOpened);
  });

  it('marks the file opened and reports once when files first appear', () => {
    const a = pdf('a.pdf');
    mount({ analyticsTool: 'merge', hasFiles: false, file: null, multiple: false });
    expect(opened()).toBe(false);
    expect(announced).toBe(0);
    mount({ analyticsTool: 'merge', hasFiles: true, file: a, multiple: false });
    mount({ analyticsTool: 'merge', hasFiles: true, file: a, multiple: false });
    expect(opened()).toBe(true);
    expect(announced).toBeGreaterThan(0);
    expect(reportToolLifecycleEvent).toHaveBeenCalledTimes(1);
    expect(reportToolLifecycleEvent).toHaveBeenCalledWith('tool_file_accepted', 'merge');
  });

  it('marks even without an analytics tool, and reports nothing', () => {
    mount({ analyticsTool: undefined, hasFiles: true, file: pdf('a.pdf'), multiple: false });
    expect(opened()).toBe(true);
    expect(announced).toBeGreaterThan(0);
    expect(reportToolLifecycleEvent).not.toHaveBeenCalled();
  });

  it('reports again when a single-file tool replaces its file', () => {
    mount({ analyticsTool: 'merge', hasFiles: true, file: pdf('a.pdf'), multiple: false });
    mount({ analyticsTool: 'merge', hasFiles: true, file: pdf('b.pdf'), multiple: false });
    expect(reportToolLifecycleEvent).toHaveBeenCalledTimes(2);
  });

  it('does not report a changed file in a multiple-file tool', () => {
    mount({ analyticsTool: 'merge', hasFiles: true, file: pdf('a.pdf'), multiple: true });
    mount({ analyticsTool: 'merge', hasFiles: true, file: pdf('b.pdf'), multiple: true });
    expect(reportToolLifecycleEvent).toHaveBeenCalledTimes(1);
  });

  it('does nothing with no files', () => {
    mount({ analyticsTool: 'merge', hasFiles: false, file: null, multiple: false });
    expect(opened()).toBe(false);
    expect(announced).toBe(0);
    expect(reportToolLifecycleEvent).not.toHaveBeenCalled();
  });

  it('counts the document each acceptance is about: the file, or the first one a list tool names', () => {
    const [a, b, first] = [pdf('a.pdf'), pdf('b.pdf'), pdf('first.pdf')];
    const documents = () => vi.mocked(reportDocumentOpened).mock.calls.map(([tool, file]) => [tool, file]);
    mount({ analyticsTool: 'split', hasFiles: true, file: a, multiple: false });
    mount({ analyticsTool: 'split', hasFiles: true, file: b, multiple: false });
    render(null, host);
    mount({ analyticsTool: 'merge', hasFiles: true, file: null, multiple: true, document: first });
    mount({ analyticsTool: 'merge', hasFiles: true, file: null, multiple: true, document: a }); // reordered: the same work
    const calls = documents();
    expect(calls.map(([tool]) => tool)).toEqual(['split', 'split', 'merge']);
    expect([calls[0][1] === a, calls[1][1] === b, calls[2][1] === first]).toEqual([true, true, true]);
  });

  it('counts a document that is named only after the files were accepted, once', () => {
    const late = pdf('late.pdf');
    mount({ analyticsTool: 'compress', hasFiles: true, file: null, multiple: false });
    expect(reportDocumentOpened).not.toHaveBeenCalled();
    mount({ analyticsTool: 'compress', hasFiles: true, file: null, multiple: false, document: late });
    mount({ analyticsTool: 'compress', hasFiles: true, file: pdf('cover.png'), multiple: false, document: late });
    expect(vi.mocked(reportDocumentOpened).mock.calls.map(([, file]) => file === late)).toEqual([true]);
  });

  // PDK-168: what the device had reaches a report from every tool, not only the editors and Merge.
  it('notes the device facts once a file is in front of the person, in any tool', async () => {
    await mount({ analyticsTool: undefined, hasFiles: false, file: null, multiple: false });
    expect(recordEnvironment).not.toHaveBeenCalled();
    await mount({ analyticsTool: undefined, hasFiles: true, file: pdf('a.pdf'), multiple: false });
    expect(recordEnvironment).toHaveBeenCalled();
  });
});
