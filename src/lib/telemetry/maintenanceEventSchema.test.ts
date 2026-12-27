import { describe, expect, it } from 'vitest';
import {
  EXPORT_DURATION_BUCKETS,
  EXPORT_ERROR_CODES,
  FIELD_COUNT_BUCKETS,
  PAGE_KINDS,
  FORM_DETECTION_MISSING,
  PAGE_TREE_OUTCOMES,
  PAGE_TREE_ROOTS,
  PAGE_TREE_SHAPES,
  SW_INSTALL_MISSED_BUCKETS,
  SW_INSTALL_REASONS,
  FORM_DETECTION_ERROR_CODES,
  parseMaintenanceEvent,
} from './maintenanceEventSchema.ts';

const exportSuccess = (duration_bucket: string) => ({
  name: 'sign_export',
  properties: { outcome: 'success', duration_bucket },
});
const exportFailure = (duration_bucket: string, error_code: string) => ({
  name: 'sign_export',
  properties: { outcome: 'failure', duration_bucket, error_code },
});
const detectionSuccess = (field_count_bucket: string) => ({
  name: 'sign_form_detection',
  properties: { outcome: 'success', field_count_bucket },
});
const detectionWithKind = (field_count_bucket: string, page_kind: unknown) => ({
  name: 'sign_form_detection',
  properties: { outcome: 'success', field_count_bucket, page_kind },
});
const detectionFailure = (error_code: string) => ({
  name: 'sign_form_detection',
  properties: { outcome: 'failure', error_code },
});

const pageTree = (outcome: unknown, shape: unknown, roots: unknown) => ({
  name: 'pdf_page_tree',
  properties: { outcome, shape, roots },
});

const legit: unknown[] = [
  ...EXPORT_DURATION_BUCKETS.map(exportSuccess),
  ...EXPORT_DURATION_BUCKETS.flatMap((d) => EXPORT_ERROR_CODES.map((c) => exportFailure(d, c))),
  ...FIELD_COUNT_BUCKETS.map(detectionSuccess),
  ...FORM_DETECTION_ERROR_CODES.map(detectionFailure),
  ...PAGE_TREE_OUTCOMES.flatMap((o) => PAGE_TREE_SHAPES.flatMap((s) => PAGE_TREE_ROOTS.map((r) => pageTree(o, s, r)))),
];

describe('parseMaintenanceEvent accepts', () => {
  it('covers every list value', () => {
    expect(FORM_DETECTION_ERROR_CODES).toHaveLength(6);
    expect(legit).toHaveLength(4 + 16 + 4 + 6 + 2 * 3 * 3);
  });
  it.each(legit.map((e) => [JSON.stringify(e), e] as const))('round-trips %s', (_label, event) => {
    expect(parseMaintenanceEvent(event)).toEqual(event);
    expect(parseMaintenanceEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
  });
  it('returns a frozen copy, never the input', () => {
    const input = exportFailure('under_1s', 'cancelled');
    const out = parseMaintenanceEvent(input)!;
    expect(out).not.toBe(input);
    expect(out.properties).not.toBe(input.properties);
    expect(Object.isFrozen(out)).toBe(true);
    expect(Object.isFrozen(out.properties)).toBe(true);
    const d = parseMaintenanceEvent(detectionSuccess('none'))!;
    expect(Object.isFrozen(d)).toBe(true);
    expect(Object.isFrozen(d.properties)).toBe(true);
  });
});

describe('parseMaintenanceEvent rejects', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'sign_export'],
    ['a number', 1],
    ['a boolean', true],
    ['an array', []],
    ['an array of the event', [exportSuccess('under_1s')]],
  ])('non-object: %s', (_l, v) => {
    expect(parseMaintenanceEvent(v)).toBeNull();
  });

  it('missing or extra top-level keys', () => {
    const ok = exportSuccess('under_1s');
    expect(parseMaintenanceEvent({})).toBeNull();
    expect(parseMaintenanceEvent({ name: ok.name })).toBeNull();
    expect(parseMaintenanceEvent({ properties: ok.properties })).toBeNull();
    expect(parseMaintenanceEvent({ ...ok, extra: 1 })).toBeNull();
    expect(parseMaintenanceEvent({ ...ok, message: 'hi' })).toBeNull();
  });

  it('an unknown or near-miss name', () => {
    const props = { outcome: 'success', duration_bucket: 'under_1s' };
    for (const name of ['sign_import', 'Sign_Export', 'sign_export ', '', 'constructor', null, 1, ['sign_export']]) {
      expect(parseMaintenanceEvent({ name, properties: props })).toBeNull();
    }
  });

  it('properties that are not an object', () => {
    for (const properties of [null, undefined, 'x', 1, [], [{ outcome: 'success', duration_bucket: 'under_1s' }]]) {
      expect(parseMaintenanceEvent({ name: 'sign_export', properties })).toBeNull();
      expect(parseMaintenanceEvent({ name: 'sign_form_detection', properties })).toBeNull();
    }
  });

  it('an extra property on every legitimate shape', () => {
    for (const extra of ['message', 'label', 'field_count', 'duration_ms', 'stack']) {
      for (const e of legit as { name: string; properties: object }[]) {
        expect(parseMaintenanceEvent({ name: e.name, properties: { ...e.properties, [extra]: 'x' } })).toBeNull();
      }
    }
  });

  it('a missing property on every legitimate shape', () => {
    for (const e of legit as { name: string; properties: Record<string, string> }[]) {
      for (const key of Object.keys(e.properties)) {
        const { [key]: _dropped, ...rest } = e.properties;
        expect(parseMaintenanceEvent({ name: e.name, properties: rest })).toBeNull();
      }
    }
  });

  it('page_kind: every kind, the old shape, and nothing else', () => {
    for (const kind of PAGE_KINDS) {
      expect(parseMaintenanceEvent(detectionWithKind('none', kind))?.properties).toEqual({
        outcome: 'success',
        field_count_bucket: 'none',
        page_kind: kind,
      });
    }
    expect(parseMaintenanceEvent(detectionSuccess('none'))).not.toBeNull();
    for (const bad of ['scan', '', 'Text', 'text ', null, undefined, 1, ['text'], { a: 1 }]) {
      expect(parseMaintenanceEvent(detectionWithKind('none', bad))).toBeNull();
    }
    expect(
      parseMaintenanceEvent({ name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'cancelled', page_kind: 'text' } }),
    ).toBeNull();
    expect(
      parseMaintenanceEvent({ name: 'sign_export', properties: { outcome: 'success', duration_bucket: 'under_1s', page_kind: 'text' } }),
    ).toBeNull();
  });

  it('missing: each value on not_started, and nowhere else', () => {
    expect([...FORM_DETECTION_MISSING]).toEqual(['document', 'pages', 'bytes', 'several']);
    for (const missing of FORM_DETECTION_MISSING) {
      expect(parseMaintenanceEvent({ name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'not_started', missing } })?.properties).toEqual({
        outcome: 'failure',
        error_code: 'not_started',
        missing,
      });
    }
    for (const bad of ['all', '', 'Document', 'document ', null, undefined, 1, ['document']]) {
      expect(parseMaintenanceEvent({ name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'not_started', missing: bad } })).toBeNull();
    }
    expect(parseMaintenanceEvent({ name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'cancelled', missing: 'document' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_form_detection', properties: { outcome: 'success', field_count_bucket: 'none', missing: 'document' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_export', properties: { outcome: 'success', duration_bucket: 'under_1s', missing: 'document' } })).toBeNull();
  });

  it('crossed shapes', () => {
    expect(parseMaintenanceEvent({ name: 'sign_export', properties: { outcome: 'success', duration_bucket: 'under_1s', error_code: 'cancelled' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'cancelled', field_count_bucket: 'none' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_form_detection', properties: { outcome: 'success', field_count_bucket: 'none', error_code: 'cancelled' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_export', properties: { outcome: 'failure', error_code: 'cancelled' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_export', properties: { outcome: 'success', field_count_bucket: 'none' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_export', properties: { outcome: 'success', duration_bucket: 'under_1s', field_count_bucket: 'none' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_form_detection', properties: { outcome: 'success', duration_bucket: 'under_1s' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_form_detection', properties: { outcome: 'failure', duration_bucket: 'under_1s', error_code: 'cancelled' } })).toBeNull();
  });

  it('detection-only codes on sign_export', () => {
    for (const code of ['modules_unavailable', 'not_started']) {
      expect(parseMaintenanceEvent(exportFailure('under_1s', code))).toBeNull();
      expect(parseMaintenanceEvent(detectionFailure(code))).not.toBeNull();
    }
  });

  it('values of the wrong type', () => {
    for (const bad of [1, 0, true, null, undefined, ['under_1s'], { a: 1 }]) {
      expect(parseMaintenanceEvent(exportSuccess(bad as never))).toBeNull();
      expect(parseMaintenanceEvent(exportFailure('under_1s', bad as never))).toBeNull();
      expect(parseMaintenanceEvent(detectionSuccess(bad as never))).toBeNull();
      expect(parseMaintenanceEvent(detectionFailure(bad as never))).toBeNull();
      expect(parseMaintenanceEvent({ name: 'sign_export', properties: { outcome: bad, duration_bucket: 'under_1s' } })).toBeNull();
    }
  });

  it('near-miss values', () => {
    expect(parseMaintenanceEvent(detectionSuccess('None'))).toBeNull();
    expect(parseMaintenanceEvent(detectionSuccess('none '))).toBeNull();
    expect(parseMaintenanceEvent(detectionFailure('not_started '))).toBeNull();
    expect(parseMaintenanceEvent(detectionFailure('Not_Started'))).toBeNull();
    expect(parseMaintenanceEvent(exportSuccess('under_1S'))).toBeNull();
    expect(parseMaintenanceEvent(exportSuccess(''))).toBeNull();
    expect(parseMaintenanceEvent(exportFailure('under_1s', 'Cancelled'))).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_export', properties: { outcome: 'Success', duration_bucket: 'under_1s' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'sign_export', properties: { outcome: 'partial', duration_bucket: 'under_1s' } })).toBeNull();
  });

  it('prototype keys smuggled through JSON.parse', () => {
    const ok = '{"outcome":"success","duration_bucket":"under_1s"}';
    expect(parseMaintenanceEvent(JSON.parse(`{"name":"sign_export","properties":${ok},"__proto__":{"x":1}}`))).toBeNull();
    expect(parseMaintenanceEvent(JSON.parse(`{"name":"sign_export","properties":${ok},"constructor":{}}`))).toBeNull();
    expect(parseMaintenanceEvent(JSON.parse(`{"__proto__":"sign_export","properties":${ok}}`))).toBeNull();
    expect(parseMaintenanceEvent(JSON.parse(`{"constructor":"sign_export","properties":${ok}}`))).toBeNull();
    expect(
      parseMaintenanceEvent(JSON.parse('{"name":"sign_export","properties":{"outcome":"success","duration_bucket":"under_1s","__proto__":{"a":1}}}')),
    ).toBeNull();
    expect(
      parseMaintenanceEvent(JSON.parse('{"name":"sign_export","properties":{"outcome":"success","constructor":"under_1s"}}')),
    ).toBeNull();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe('pdf_page_tree', () => {
  it('rejects a value off a list, a wrong type, an extra key and a missing key', () => {
    expect(parseMaintenanceEvent(pageTree('success', 'no_pages_key', 'one'))).toBeNull();
    expect(parseMaintenanceEvent(pageTree('repaired', 'other', 'one'))).toBeNull();
    expect(parseMaintenanceEvent(pageTree('repaired', 'no_pages_key', 'two'))).toBeNull();
    expect(parseMaintenanceEvent(pageTree('repaired', 'no_pages_key', 1))).toBeNull();
    expect(parseMaintenanceEvent(pageTree('repaired', null, 'one'))).toBeNull();
    expect(
      parseMaintenanceEvent({ name: 'pdf_page_tree', properties: { outcome: 'repaired', shape: 'no_pages_key', roots: 'one', page_count: 'x' } }),
    ).toBeNull();
    expect(parseMaintenanceEvent({ name: 'pdf_page_tree', properties: { outcome: 'repaired', shape: 'no_pages_key' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'pdf_page_tree', properties: { outcome: 'failure', error_code: 'cancelled' } })).toBeNull();
  });

  it('takes the tool off the registry, and still takes an event without one from an older build', () => {
    const withTool = { name: 'pdf_page_tree', properties: { outcome: 'repaired', shape: 'no_pages_key', roots: 'one', tool: 'redact' } };
    expect(parseMaintenanceEvent(withTool)).toEqual(withTool);
    expect(parseMaintenanceEvent(pageTree('repaired', 'no_pages_key', 'one'))).not.toBeNull();
    expect(parseMaintenanceEvent({ ...withTool, properties: { ...withTool.properties, tool: 'paint' } })).toBeNull();
    expect(parseMaintenanceEvent({ ...withTool, properties: { ...withTool.properties, tool: 3 } })).toBeNull();
  });
});

describe('scan_camera_photo', () => {
  it('takes a bucket off the list and nothing else', () => {
    const properties = { outcome: 'taken', long_edge: 'under_2000' };
    expect(parseMaintenanceEvent({ name: 'scan_camera_photo', properties })).toEqual({ name: 'scan_camera_photo', properties });
    expect(parseMaintenanceEvent({ name: 'scan_camera_photo', properties: { ...properties, long_edge: '1920' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'scan_camera_photo', properties: { ...properties, width: 1 } })).toBeNull();
  });

});

describe('values the other cases do not reach', () => {
  it.each([
    ['a page tree event naming its tool', { name: 'pdf_page_tree', properties: { outcome: 'failed', shape: 'no_pages_key', roots: 'none', tool: 'compress' } }],
    ['a sideways scan', { name: 'highlight_scan_check', properties: { outcome: 'sideways' } }],
    ['a large camera photo', { name: 'scan_camera_photo', properties: { outcome: 'taken', long_edge: '3000_or_more' } }],
  ])('accepts %s', (_l, event) => {
    expect(parseMaintenanceEvent(event)).toEqual(event);
  });
});

describe('highlight_scan_check', () => {
  it('takes a verdict off the list and nothing else', () => {
    const properties = { outcome: 'spread' };
    expect(parseMaintenanceEvent({ name: 'highlight_scan_check', properties })).toEqual({ name: 'highlight_scan_check', properties });
    expect(parseMaintenanceEvent({ name: 'highlight_scan_check', properties: { outcome: 'crooked' } })).toBeNull();
    expect(parseMaintenanceEvent({ name: 'highlight_scan_check', properties: { ...properties, pages: 3 } })).toBeNull();
  });

});

describe('sw_install (MEM-24)', () => {
  const sw = (properties: Record<string, unknown>) => ({ name: 'sw_install', properties });
  const ok = { outcome: 'failure', reason: 'storage', missed: '0' };

  it('keeps the closed lists exactly', () => {
    expect([...SW_INSTALL_REASONS]).toEqual([
      'other_build', 'manifest_unreadable', 'storage', 'root_unreachable', 'root_mismatch', 'files_missed',
    ]);
    expect([...SW_INSTALL_MISSED_BUCKETS]).toEqual(['0', '1', '2-5', '6-20', '21+']);
  });
  it('accepts every reason with every bucket', () => {
    for (const reason of SW_INSTALL_REASONS) {
      for (const missed of SW_INSTALL_MISSED_BUCKETS) {
        const event = sw({ outcome: 'failure', reason, missed });
        expect(parseMaintenanceEvent(event)).toEqual(event);
      }
    }
  });
  it.each([
    ['an unknown reason', { ...ok, reason: 'boom' }],
    ['an unknown bucket', { ...ok, missed: '3' }],
    ['a numeric bucket', { ...ok, missed: 0 }],
    ['an extra url', { ...ok, url: 'https://pdkef.com/' }],
    ['a wrong outcome', { ...ok, outcome: 'success' }],
    ['a missing reason', { outcome: 'failure', missed: '0' }],
    ['a missing bucket', { outcome: 'failure', reason: 'storage' }],
    ['a missing outcome', { reason: 'storage', missed: '0' }],
  ])('rejects %s', (_l, properties) => {
    expect(parseMaintenanceEvent(sw(properties))).toBeNull();
  });
});

describe('offline_dead_end (PDK-287)', () => {
  const dead = (properties: Record<string, unknown>) => ({ name: 'offline_dead_end', properties });

  it.each([
    ['home answered', { page: 'sign', answer: 'home' }],
    ['the browser error, on the home page', { page: 'home', answer: 'error' }],
    ['a held hand-off', { page: 'compress', answer: 'held_back' }],
    ['a build', { page: 'other', answer: 'home', build: 'abc1234' }],
  ])('accepts %s', (_l, properties) => {
    expect(parseMaintenanceEvent(dead(properties))).toEqual(dead(properties));
  });

  it.each([
    ['a path as the page', { page: '/sign/', answer: 'home' }],
    ['an unknown answer', { page: 'sign', answer: 'blank' }],
    ['a long build', { page: 'sign', answer: 'home', build: 'abc1234def' }],
    ['a build that is no commit', { page: 'sign', answer: 'home', build: 'zzzzzzz' }],
    ['an empty build', { page: 'sign', answer: 'home', build: '' }],
    ['an extra url', { page: 'sign', answer: 'home', url: 'https://pdkef.com/' }],
    ['a missing answer', { page: 'sign' }],
  ])('rejects %s', (_l, properties) => {
    expect(parseMaintenanceEvent(dead(properties))).toBeNull();
  });
});
