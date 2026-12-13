import { describe, expect, it } from 'vitest';
import { stopLines } from './errors-stops.mjs';

const f = (area, step) => `${area}|TypeError|a.js:1:2|${step}|chromium-143`;
const sample = (diary, tool = '/redact/') => JSON.stringify({ tool, diary });
const one = (diary, step = 'open') => stopLines([[f('redact', step), 3]], new Map([[f('redact', step), sample(diary)]]), 1);

describe('stopLines', () => {
  it('an import stall stops after pdfjs_req, never doc_req', () => {
    const lines = one('open_new.0 pdfjs_req.0 open_stall.4');
    expect(lines[0]).toBe('count | area | tool | where it stopped | context');
    expect(lines[1]).toBe('3 | redact | redact | open: after pdfjs_req, never doc_req | -');
  });

  it('a parse stall with no doc_data stops after doc_req, never doc_data', () => {
    expect(one('open_saved.0 doc_req.1 open_stall.4')[1]).toContain('after doc_req, never doc_data');
  });

  it('a stall after doc_ok never reached open_ok', () => {
    expect(one('open_new.0 pdfjs_ok.1 doc_req.1 doc_data.2 doc_ok.3 open_stall.4')[1]).toContain('after doc_ok, never open_ok');
  });

  it('page signals are context, never reached', () => {
    const line = one('open_new.0 tab_hidden.1 net_off.2 sw_new.3 tab_shown.4 net_on.5')[1];
    expect(line).toContain('after open_new, never doc_req');
    expect(line.endsWith('| new version, offline, tab hidden')).toBe(true);
  });

  it('sums counts of fields in the same group and strips slashes from the tool', () => {
    const a = f('sign', 'open');
    const b = `sign|Error|b.js:1:2|open|chromium-150`;
    const s = new Map([[a, sample('doc_req.1', '/he/sign/')], [b, sample('doc_req.2', '/he/sign/')]]);
    const lines = stopLines([[a, 2], [b, 5]], s, 1);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe('7 | sign | he/sign | open: after doc_req, never doc_data | -');
  });

  it('no diary reads "older page" and sorts last; bad JSON counts as no sample', () => {
    const a = f('redact', 'open');
    const b = f('drafts', 'save');
    const c = f('merge', 'x');
    const s = new Map([[a, '{not json'], [b, sample('doc_req.1')]]);
    const lines = stopLines([[a, 50], [b, 1], [c, 9]], s, 1);
    expect(lines[1]).toContain('save: after doc_req');
    expect(lines[2]).toContain('no diary (older page)');
    expect(lines[3]).toContain('no diary (older page)');
  });

  it('empty table', () => {
    expect(stopLines([], new Map(), 7)).toEqual(['(none in the last 7 days)']);
  });
});
