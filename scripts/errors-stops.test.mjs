import { describe, expect, it } from 'vitest';
import { stopLines } from './errors-stops.mjs';

const f = (area, step) => `${area}|TypeError|a.js:1:2|${step}|chromium-143`;
const sample = (diary, tool = '/redact/') => JSON.stringify({ tool, diary });
const one = (diary, step = 'open') => stopLines([[f('redact', step), 3]], new Map([[f('redact', step), sample(diary)]]), 1);

describe('stopLines', () => {
  it('an import stall stops after pdfjs_req, never doc_req', () => {
    const lines = one('open_new.0 pdfjs_req.0 open_stall.4', 'load_timeout_pdfjs_import');
    expect(lines[0]).toBe('count | area | tool | where it stopped | context');
    expect(lines[1]).toBe('3 | redact | redact | load_timeout_pdfjs_import: open stalled after pdfjs_req, never doc_req | -');
  });

  it('a parse stall with no doc_data stops after doc_req, never doc_data', () => {
    expect(one('open_saved.0 doc_req.1 open_stall.4', 'load_timeout_parse')[1]).toContain('load_timeout_parse: open stalled after doc_req, never doc_data');
  });

  it('a stall after doc_ok never reached open_ok', () => {
    expect(one('open_new.0 pdfjs_ok.1 doc_req.1 doc_data.2 doc_ok.3 open_stall.4')[1]).toContain('after doc_ok, never open_ok');
  });

  it('page signals are context, never reached', () => {
    const line = one('open_new.0 tab_hidden.1 net_off.2 sw_new.3 tab_shown.4 net_on.5')[1];
    expect(line).toContain('after open_new, never doc_req');
    expect(line.endsWith('| new version, offline, tab hidden')).toBe(true);
  });

  it('names the environment codes as context and never counts them as chain steps', () => {
    const line = one('open_new.0 mem_low.0 disk_low.1 net_slow.1 sw_waiting.2')[1];
    expect(line).toContain('after open_new, never doc_req');
    expect(line.endsWith('| little storage, low memory, slow connection, update waiting')).toBe(true);
    expect(one('mem_low.0 disk_low.1', 'not_started_document')[1]).toContain('no open in diary | little storage, low memory');
  });

  it('sums counts of fields in the same group and strips slashes from the tool', () => {
    const a = f('sign', 'open');
    const b = `sign|Error|b.js:1:2|open|chromium-150`;
    const s = new Map([[a, sample('doc_req.1', '/he/sign/')], [b, sample('doc_req.2', '/he/sign/')]]);
    const lines = stopLines([[a, 2], [b, 5]], s, 1);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe('7 | sign | he/sign | open: open still running after doc_req, never doc_data (open start not in diary) | -');
  });

  it('no diary reads "older page" and sorts last; bad JSON counts as no sample', () => {
    const a = f('redact', 'open');
    const b = f('drafts', 'save');
    const c = f('merge', 'x');
    const s = new Map([[a, '{not json'], [b, sample('doc_req.1')]]);
    const lines = stopLines([[a, 50], [b, 1], [c, 9]], s, 1);
    expect(lines[1]).toContain('save: open still running after doc_req, never doc_data (open start not in diary)');
    expect(lines[2]).toContain('no diary (older page)');
    expect(lines[3]).toContain('no diary (older page)');
  });

  it('only the last open counts', () => {
    const d = 'open_new.0 pdfjs_req.0 pdfjs_ok.1 doc_req.1 doc_data.2 doc_ok.3 open_ok.4 open_new.9 pdfjs_req.9 open_stall.12';
    expect(one(d, 'load_document')[1]).toContain('load_document: open stalled after pdfjs_req, never doc_req');
  });

  it('a read failure names the failure and never says never', () => {
    const l = one('open_new.0 doc_req.1 doc_err.2', 'load_document')[1];
    expect(l).toContain('load_document: open failed reading after doc_req');
    expect(l).not.toContain('never');
    expect(one('open_new.0 pdfjs_req.1 pdfjs_err.2', 'load_document')[1]).toContain('open failed loading the reader after pdfjs_req |');
  });

  it('a non-open step after a finished open says so', () => {
    const d = 'open_new.0 pdfjs_req.0 pdfjs_ok.1 doc_req.1 doc_data.2 doc_ok.3 open_ok.4';
    expect(one(d, 'stall_export')[1]).toBe('3 | redact | redact | stall_export: open finished after open_ok | -');
    expect(one('open_new.0 doc_req.1 open_stall.2', 'stall_run')[1]).toContain('stall_run: open stalled after doc_req');
  });

  it('page signals only: no open in diary, context kept', () => {
    expect(one('tab_hidden.1 net_off.2', 'not_started_document')[1]).toBe('3 | redact | redact | not_started_document: no open in diary | offline, tab hidden');
  });

  it('a ring that lost the open start says so', () => {
    expect(one('doc_req.1 doc_data.2 open_stall.3', 'sw_pdfjs_worker_serve_shorter')[1]).toContain(
      'sw_pdfjs_worker_serve_shorter: open stalled after doc_data, never doc_ok (open start not in diary)',
    );
  });

  it('a missing step prints ?', () => {
    const k = 'redact|TypeError|a.js:1:2';
    const l = stopLines([[k, 1]], new Map([[k, sample('open_new.0')]]), 1)[1];
    expect(l).toContain('?: open still running after open_new');
    expect(l).not.toContain('undefined');
  });

  it('empty table', () => {
    expect(stopLines([], new Map(), 7)).toEqual(['(none in the last 7 days)']);
  });
});
