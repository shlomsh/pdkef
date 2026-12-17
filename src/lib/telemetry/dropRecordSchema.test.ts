import { describe, expect, it } from 'vitest';
import { DROP_CAUSES, DROP_NAMES, DROP_SERVED, DROP_VIA, IGNORED_NAMES, dropRecordField, parseDropRecord, parseErrorReport } from './errorReportSchema.ts';
import { parseMaintenanceEvent } from './maintenanceEventSchema.ts';
import { parseUsageEvent } from './usageEventSchema.ts';

const base = { kind: 'dropped', area: 'redact', step: 'export', reason: 'non_error', type: 'string' };

describe('parseDropRecord (DEBT-44)', () => {
  it('accepts the five required keys, with or without name and build', () => {
    expect(parseDropRecord(base)).toEqual(base);
    const full = { ...base, reason: 'ignored', type: 'DOMException', name: 'AbortError', build: '08e10cf' };
    expect(parseDropRecord(JSON.parse(JSON.stringify(full)))).toEqual(full);
    expect(Object.isFrozen(parseDropRecord(base))).toBe(true);
  });

  it('accepts a chunk that is a bare script file name, and rejects anything else (PDK-158)', () => {
    for (const chunk of ['RedactWorkspace.Bx12ab_C.js', 'pdf-lib.mjs']) expect(parseDropRecord({ ...base, chunk })).toEqual({ ...base, chunk });
    for (const chunk of ['/_astro/A.js', 'https://pdkef.com/A.js', 'A.js?v=1', 'a:b.js', 'A.css', '.js', `${'a'.repeat(121)}.js`, 5, null])
      expect(parseDropRecord({ ...base, chunk })).toBeNull();
  });
  it('accepts served and via only from their closed lists, and stores them after the chunk (PDK-158)', () => {
    for (const served of DROP_SERVED) expect(parseDropRecord({ ...base, served })).toEqual({ ...base, served });
    for (const via of DROP_VIA) expect(parseDropRecord({ ...base, via })).toEqual({ ...base, via });
    for (const bad of ['text/html', 'HTML', '', 5, null]) {
      expect(parseDropRecord({ ...base, served: bad })).toBeNull();
      expect(parseDropRecord({ ...base, via: bad })).toBeNull();
    }
    expect(dropRecordField(parseDropRecord({ ...base, chunk: 'A.js', served: 'html', via: 'cache' })!, 'chromium')).toBe('redact|export|non_error|string|-|-|chromium|-|A.js|html|cache');
  });
  it('stores the chunk after the cause, - when absent', () => {
    expect(dropRecordField(parseDropRecord({ ...base, cause: 'module_load', chunk: 'A.js' })!, 'chromium')).toBe('redact|export|non_error|string|-|-|chromium|module_load|A.js|-|-');
    expect(dropRecordField(parseDropRecord(base)!, 'chromium')).toBe('redact|export|non_error|string|-|-|chromium|-|-|-|-');
  });
  it('accepts a cause off the closed list (DEBT-57)', () => {
    for (const cause of DROP_CAUSES) expect(parseDropRecord({ ...base, cause })).toEqual({ ...base, cause });
  });

  it.each([
    ['another kind', { ...base, kind: 'report' }],
    ['an unknown area', { ...base, area: 'nowhere' }],
    ['a step that is not an identifier', { ...base, step: 'Export step' }],
    ['an unknown reason', { ...base, reason: 'dedup' }],
    ['an unknown type', { ...base, type: 'Weird' }],
    ['a name off the list', { ...base, name: 'fm' }],
    ['a message smuggled as a name', { ...base, name: 'secret.pdf' }],
    ['a malformed build', { ...base, build: 'HEAD' }],
    ['a cause off the list', { ...base, cause: 'Load failed' }],
    ['an extra key', { ...base, message: 'x' }],
    ['a missing key', { kind: 'dropped', area: 'redact', step: 'export', reason: 'no_frame' }],
    ['an array', [base]],
  ])('rejects %s', (_what, value) => {
    expect(parseDropRecord(value)).toBeNull();
  });

  it('is never mistaken for a report or an event, and they are never mistaken for it', () => {
    expect(parseErrorReport(base)).toBeNull();
    expect(parseMaintenanceEvent(base)).toBeNull();
    expect(parseUsageEvent(base)).toBeNull();
    expect(parseDropRecord({ name: 'tool_operation_failed', properties: { tool: 'redact' } })).toBeNull();
  });

  it('every ignored name may travel as a drop name', () => {
    for (const name of IGNORED_NAMES) expect(DROP_NAMES).toContain(name);
  });

  it('stores under one field, with - for an absent name, build or cause, the cause then the chunk last', () => {
    expect(dropRecordField(parseDropRecord(base)!, 'ios-26')).toBe('redact|export|non_error|string|-|-|ios-26|-|-|-|-');
    const full = parseDropRecord({ ...base, reason: 'encrypted', type: 'custom', name: 'EncryptedPDFError', build: '08e10cf', cause: 'other' })!;
    expect(dropRecordField(full, 'chromium-154')).toBe('redact|export|encrypted|custom|EncryptedPDFError|08e10cf|chromium-154|other|-|-|-');
  });
});
