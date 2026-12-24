import { describe, expect, it } from 'vitest';
import { parseErrorReport } from './errorReportSchema.ts';
import { parseMaintenanceEvent } from './maintenanceEventSchema.ts';
import {
  ANALYTICS_TOOLS,
  TOOL_LIFECYCLE_EVENTS,
  parseUsageEvent,
  NAVIGATION_TYPES,
  usageEventField,
  usagePageField,
  SINCES,
  FILE_SOURCES,
  VISITS,
  COUNT_BUCKETS,
  TIME_BUCKETS,
  usageMeasureField,
  DOWNLOAD_BUCKETS,
  PAGE_BANDS,
  MEMORY_BANDS,
  CORE_BANDS,
  STAGE_BANDS,
} from './usageEventSchema.ts';

const ev = (name: unknown, tool: unknown) => ({ name, properties: { tool } });

const legit = TOOL_LIFECYCLE_EVENTS.flatMap((n) => ANALYTICS_TOOLS.map((t) => ev(n, t)));

describe('parseUsageEvent accepts', () => {
  it('covers every list value', () => {
    expect(TOOL_LIFECYCLE_EVENTS).toHaveLength(6);
    expect(ANALYTICS_TOOLS).toHaveLength(13);
    expect(legit).toHaveLength(78);
  });
  it.each(legit.map((e) => [JSON.stringify(e), e] as const))('round-trips %s', (_label, event) => {
    expect(parseUsageEvent(event)).toEqual(event);
    expect(parseUsageEvent(JSON.parse(JSON.stringify(event)))).toEqual(event);
  });
  it('returns a frozen copy, never the input', () => {
    const input = ev('tool_result_ready', 'merge');
    const out = parseUsageEvent(input)!;
    expect(out).not.toBe(input);
    expect(out.properties).not.toBe(input.properties);
    expect(Object.isFrozen(out)).toBe(true);
    expect(Object.isFrozen(out.properties)).toBe(true);
  });
  it('gives every event a distinct counter field', () => {
    const fields = legit.map((e) => usageEventField(parseUsageEvent(e)!));
    expect(new Set(fields).size).toBe(78);
    expect(usageEventField(parseUsageEvent(ev('tool_result_ready', 'merge'))!)).toBe('tool_result_ready|merge');
  });
});

describe('the first flag', () => {
  const first = { name: 'tool_operation_failed', properties: { tool: 'redact', first: true } };
  it('is accepted alone or with a build, and kept', () => {
    expect(parseUsageEvent(first)).toEqual(first);
    const stamped = { name: 'tool_operation_failed', properties: { tool: 'redact', build: '08e10cf', first: true } };
    expect(parseUsageEvent(stamped)).toEqual(stamped);
  });
  it.each([false, 'true', 1, null])('rejects first: %s', (value) => {
    expect(parseUsageEvent({ ...first, properties: { tool: 'redact', first: value } })).toBeNull();
  });
});

describe('how the page load started (DEBT-57)', () => {
  const firstWith = (nav: unknown) => ({ name: 'tool_file_accepted', properties: { tool: 'redact', first: true, nav } });
  it.each(NAVIGATION_TYPES.map((nav) => [nav]))('accepts nav %s on a first event, and files it in the page field', (nav) => {
    const parsed = parseUsageEvent(firstWith(nav));
    expect(parsed).toEqual(firstWith(nav));
    expect(usagePageField(parsed!)).toBe(`pg:tool_file_accepted|redact|-|-|${nav}|-`);
  });
  it('lists the four navigation types the browser names', () => {
    expect([...NAVIGATION_TYPES]).toEqual(['navigate', 'reload', 'back_forward', 'prerender']);
  });
  it('accepts nav beside a build', () => {
    const stamped = { name: 'tool_file_accepted', properties: { tool: 'redact', build: '08e10cf', first: true, nav: 'reload' } };
    expect(parseUsageEvent(stamped)).toEqual(stamped);
  });
  it.each([['an unknown value', 'typed'], ['a number', 1], ['null', null]])('rejects nav as %s', (_what, nav) => {
    expect(parseUsageEvent(firstWith(nav))).toBeNull();
  });
  it('rejects nav on an event that is not the first of its kind', () => {
    expect(parseUsageEvent({ name: 'tool_file_accepted', properties: { tool: 'redact', nav: 'reload' } })).toBeNull();
  });
  it('has dashes in the page field without nav', () => {
    expect(usagePageField(parseUsageEvent({ name: 'tool_file_accepted', properties: { tool: 'redact', first: true } })!)).toBe('pg:tool_file_accepted|redact|-|-|-|-');
  });
});

describe('parseUsageEvent rejects', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['string', 'tool_result_ready'],
    ['number', 1],
    ['boolean', true],
    ['array', [ev('tool_result_ready', 'merge')]],
    ['empty array', []],
    ['empty object', {}],
    ['missing properties', { name: 'tool_result_ready' }],
    ['missing name', { properties: { tool: 'merge' } }],
    ['extra top-level key', { ...ev('tool_result_ready', 'merge'), extra: 1 }],
    ['unknown name', ev('tool_started', 'merge')],
    ['maintenance name', ev('sign_export', 'merge')],
    ['empty name', ev('', 'merge')],
    ['properties null', { name: 'tool_result_ready', properties: null }],
    ['properties string', { name: 'tool_result_ready', properties: 'merge' }],
    ['properties array', { name: 'tool_result_ready', properties: ['merge'] }],
    ['empty properties', { name: 'tool_result_ready', properties: {} }],
    ['extra property file', { name: 'tool_result_ready', properties: { tool: 'merge', file: 'a.pdf' } }],
    ['extra property count', { name: 'tool_result_ready', properties: { tool: 'merge', count: 2 } }],
    ['extra property name', { name: 'tool_result_ready', properties: { tool: 'merge', name: 'x' } }],
    ['wrong property key', { name: 'tool_result_ready', properties: { file: 'merge' } }],
    ['unknown tool', ev('tool_result_ready', 'ocr')],
    ['near miss Merge', ev('tool_result_ready', 'Merge')],
    ['near miss trailing space', ev('tool_result_ready', 'merge ')],
    ['near miss edit_pdf', ev('tool_result_ready', 'edit_pdf')],
    ['empty tool', ev('tool_result_ready', '')],
    ['number name', ev(1, 'merge')],
    ['array name', ev(['tool_result_ready'], 'merge')],
    ['object name', ev({}, 'merge')],
    ['number tool', ev('tool_result_ready', 1)],
    ['null tool', ev('tool_result_ready', null)],
    ['array tool', ev('tool_result_ready', ['merge'])],
    ['object tool', ev('tool_result_ready', { toString: 'merge' })],
  ])('%s', (_label, value) => {
    expect(parseUsageEvent(value)).toBeNull();
  });

  it('rejects __proto__ and constructor keys from JSON.parse', () => {
    expect(
      parseUsageEvent(JSON.parse('{"name":"tool_result_ready","properties":{"tool":"merge"},"__proto__":{"x":1}}')),
    ).toBeNull();
    expect(
      parseUsageEvent(JSON.parse('{"name":"tool_result_ready","properties":{"tool":"merge","__proto__":{}}}')),
    ).toBeNull();
    expect(
      parseUsageEvent(JSON.parse('{"name":"tool_result_ready","properties":{"tool":"merge"},"constructor":{}}')),
    ).toBeNull();
    expect(
      parseUsageEvent(JSON.parse('{"name":"tool_result_ready","properties":{"tool":"merge","constructor":"x"}}')),
    ).toBeNull();
    expect(parseUsageEvent(JSON.parse('{"name":"tool_result_ready","properties":{"__proto__":"merge"}}'))).toBeNull();
  });
});

describe('the three wire schemas never file one kind as another', () => {
  const maintenance = { name: 'sign_export', properties: { outcome: 'success', duration_bucket: 'under_1s' } };
  it('a maintenance event is not a usage event', () => {
    expect(parseMaintenanceEvent(maintenance)).not.toBeNull();
    expect(parseUsageEvent(maintenance)).toBeNull();
  });
  it('a usage event is neither a maintenance event nor an error report', () => {
    for (const e of legit) {
      expect(parseMaintenanceEvent(e)).toBeNull();
      expect(parseErrorReport(e)).toBeNull();
    }
  });
});

describe('parseUsageEvent with a build stamp (DEBT-44)', () => {
  const stamped = { name: 'tool_operation_failed', properties: { tool: 'redact', build: '08e10cf' } };
  it('accepts a stamped event and files it under its build', () => {
    expect(parseUsageEvent(stamped)).toEqual(stamped);
    expect(usageEventField(parseUsageEvent(stamped)!)).toBe('tool_operation_failed|redact|08e10cf');
  });
  it('still accepts and files an unstamped event as before', () => {
    expect(usageEventField(parseUsageEvent(ev('tool_operation_failed', 'redact'))!)).toBe('tool_operation_failed|redact');
  });
  it.each([['HEAD'], ['08E10CF'], ['08e10cfa'], [7]])('rejects build %s', (build) => {
    expect(parseUsageEvent({ name: 'tool_operation_failed', properties: { tool: 'redact', build } })).toBeNull();
  });
  it('rejects any other extra property', () => {
    expect(parseUsageEvent({ name: 'tool_operation_failed', properties: { tool: 'redact', build: '08e10cf', file: 'a' } })).toBeNull();
  });
});

describe('source, from and visit (DEBT-58)', () => {
  const props = (name: string, p: Record<string, unknown>) => ({ name, properties: { tool: 'sign', ...p } });
  it.each(FILE_SOURCES.map((s) => [s]))('accepts source %s on a file event, and files it', (source) => {
    const e = props('tool_file_accepted', { source });
    expect(parseUsageEvent(e)).toEqual(e);
    expect(usageEventField(parseUsageEvent(e)!)).toBe(`tool_file_accepted|sign|-|${source}`);
  });
  it.each(['tool_first_edit', 'tool_operation_started', 'tool_result_ready', 'tool_operation_failed'])('accepts source on %s', (name) => {
    const e = props(name, { source: 'restore' });
    expect(parseUsageEvent(e)).toEqual(e);
  });
  it('never accepts source on tool_page_viewed', () => {
    expect(parseUsageEvent(props('tool_page_viewed', { source: 'pick' }))).toBeNull();
  });
  it.each([['unknown', 'upload'], ['number', 1], ['null', null]])('rejects source as %s', (_w, source) => {
    expect(parseUsageEvent(props('tool_file_accepted', { source }))).toBeNull();
  });
  it('accepts from only on tool_file_accepted with source handoff', () => {
    const ok = props('tool_file_accepted', { source: 'handoff', from: 'merge' });
    expect(parseUsageEvent(ok)).toEqual(ok);
    expect(parseUsageEvent(props('tool_result_ready', { source: 'handoff', from: 'merge' }))).toBeNull();
    expect(parseUsageEvent(props('tool_file_accepted', { source: 'pick', from: 'merge' }))).toBeNull();
    expect(parseUsageEvent(props('tool_file_accepted', { from: 'merge' }))).toBeNull();
    expect(parseUsageEvent(props('tool_file_accepted', { source: 'handoff', from: 'ocr' }))).toBeNull();
  });
  it.each([['home'], ['open'], ['drive']])('accepts the %s page as the sender of a hand-off', (from) => {
    const ok = props('tool_file_accepted', { source: 'handoff', from });
    expect(parseUsageEvent(ok)).toEqual(ok);
  });
  it.each(VISITS.map((v) => [v]))('accepts visit %s on tool_page_viewed only', (visit) => {
    const e = props('tool_page_viewed', { visit });
    expect(parseUsageEvent(e)).toEqual(e);
    expect(parseUsageEvent(props('tool_file_accepted', { visit }))).toBeNull();
  });
  it('DEBT-61: accepts the home page on tool_page_viewed only, never as a tool elsewhere', () => {
    const home = { name: 'tool_page_viewed', properties: { tool: 'home', first: true, visit: 'new' } };
    expect(parseUsageEvent(home)).toEqual(home);
    expect(usagePageField(parseUsageEvent(home)!)).toBe('pg:tool_page_viewed|home|-|-|-|new');
    for (const name of TOOL_LIFECYCLE_EVENTS.filter((n) => n !== 'tool_page_viewed')) {
      expect(parseUsageEvent(ev(name, 'home'))).toBeNull();
    }
    expect(ANALYTICS_TOOLS).not.toContain('home');
  });
  it.each([['unknown', 'yesterday'], ['number', 1]])('rejects visit as %s', (_w, visit) => {
    expect(parseUsageEvent(props('tool_page_viewed', { visit }))).toBeNull();
  });
  it('accepts nav only beside first', () => {
    expect(parseUsageEvent(props('tool_page_viewed', { nav: 'reload' }))).toBeNull();
    const e = props('tool_page_viewed', { first: true, nav: 'reload' });
    expect(parseUsageEvent(e)).toEqual(e);
  });
});

describe('since (MEM-45)', () => {
  const props = (name: string, p: Record<string, unknown>) => ({ name, properties: { tool: 'sign', ...p } });
  it.each(SINCES.map((v) => [v]))('accepts since %s on tool_page_viewed only', (since) => {
    const e = props('tool_page_viewed', { since });
    expect(parseUsageEvent(e)).toEqual(e);
    expect(parseUsageEvent(props('tool_file_accepted', { since }))).toBeNull();
  });
  it.each([['unknown', 'yesterday'], ['number', 1]])('rejects since as %s', (_w, since) => {
    expect(parseUsageEvent(props('tool_page_viewed', { since }))).toBeNull();
  });
  it('appends since to the page field only when present', () => {
    const v = (p: Record<string, unknown>) => usagePageField(parseUsageEvent({ name: 'tool_page_viewed', properties: { tool: 'sign', first: true, ...p } })!);
    expect(v({ visit: 'week', since: 'month' })).toBe('pg:tool_page_viewed|sign|-|-|-|week|month');
    expect(v({ visit: 'week' })).toBe('pg:tool_page_viewed|sign|-|-|-|week');
  });
});

describe('tools, newtool and firsttool (MEM-45)', () => {
  const props = (name: string, p: Record<string, unknown>, tool = 'sign') => ({ name, properties: { tool, ...p } });
  const ok = { tools: '2', newtool: true, firsttool: 'merge' };
  it('accepts all three on a tool page view', () => {
    const e = props('tool_page_viewed', ok);
    expect(parseUsageEvent(e)).toEqual(e);
    const e2 = props('tool_page_viewed', { tools: '4+', firsttool: 'sign' });
    expect(parseUsageEvent(e2)).toEqual(e2);
  });
  it.each([
    ['home', props('tool_page_viewed', ok, 'home')],
    ['another event', props('tool_file_accepted', ok)],
    ['a bad bucket', props('tool_page_viewed', { ...ok, tools: '5' })],
    ['newtool not true', props('tool_page_viewed', { ...ok, newtool: false })],
    ['an unknown firsttool', props('tool_page_viewed', { ...ok, firsttool: 'nope' })],
    ['newtool without tools', props('tool_page_viewed', { newtool: true })],
    ['firsttool without tools', props('tool_page_viewed', { firsttool: 'sign' })],
    ['tools without firsttool', props('tool_page_viewed', { tools: '1' })],
  ])('rejects %s', (_w, e) => {
    expect(parseUsageEvent(e)).toBeNull();
  });
  it('leaves the counter fields as they were', () => {
    const e = parseUsageEvent({ name: 'tool_page_viewed', properties: { tool: 'sign', first: true, visit: 'week', since: 'month', net: '1', ...ok } })!;
    expect(usageEventField(e)).toBe('tool_page_viewed|sign');
    expect(usagePageField(e)).toBe('pg:tool_page_viewed|sign|-|-|-|week|month');
    expect(usageMeasureField(e)).toBe('perf:sign:week:1:-:-:-');
  });
});

describe('usageEventField shapes', () => {
  const f = (p: Record<string, unknown>) => usageEventField(parseUsageEvent({ name: 'tool_result_ready', properties: { tool: 'merge', ...p } })!);
  it('has four shapes', () => {
    expect(f({})).toBe('tool_result_ready|merge');
    expect(f({ build: '08e10cf' })).toBe('tool_result_ready|merge|08e10cf');
    expect(f({ build: '08e10cf', source: 'restore' })).toBe('tool_result_ready|merge|08e10cf|restore');
    expect(f({ source: 'restore' })).toBe('tool_result_ready|merge|-|restore');
  });
});

describe('usagePageField', () => {
  it('fills every slot, with dashes for the absent', () => {
    const e = parseUsageEvent({
      name: 'tool_file_accepted',
      properties: { tool: 'sign', first: true, nav: 'reload', source: 'handoff', from: 'merge' },
    })!;
    expect(usagePageField(e)).toBe('pg:tool_file_accepted|sign|handoff|merge|reload|-');
    const v = parseUsageEvent({ name: 'tool_page_viewed', properties: { tool: 'sign', first: true, visit: 'week' } })!;
    expect(usagePageField(v)).toBe('pg:tool_page_viewed|sign|-|-|-|week');
  });
  it('is undefined when the event is not first', () => {
    expect(usagePageField(parseUsageEvent({ name: 'tool_page_viewed', properties: { tool: 'sign', visit: 'new' } })!)).toBeUndefined();
  });
});

describe('Save to Google Drive events (MERGE-26 pilot)', () => {
  it.each(['tool_drive_shown', 'tool_drive_tapped', 'tool_drive_saved', 'tool_drive_failed'])('accepts %s with the tool and nothing from the file', (name) => {
    expect(parseUsageEvent({ name, properties: { tool: 'redact', build: 'abc1234', first: true } })).not.toBeNull();
    expect(parseUsageEvent({ name, properties: { tool: 'redact', fileName: 'a.pdf' } })).toBeNull();
    expect(parseUsageEvent({ name, properties: { tool: 'home' } })).toBeNull();
  });

  it('files them under the same counter shape as a tool event', () => {
    const event = parseUsageEvent({ name: 'tool_drive_saved', properties: { tool: 'highlight-pdf', build: 'abc1234' } });
    expect(event && usageEventField(event)).toBe('tool_drive_saved|highlight-pdf|abc1234');
  });
});

describe('performance measures (MEM-45)', () => {
  const view = (p: Record<string, unknown>, tool = 'sign') => parseUsageEvent({ name: 'tool_page_viewed', properties: { tool, ...p } });
  const on = (name: string, p: Record<string, unknown>) => parseUsageEvent({ name, properties: { tool: 'merge', ...p } });

  it('lists the buckets', () => {
    expect(COUNT_BUCKETS).toEqual(['0', '1', '2-5', '6-15', '16-30', '31-50', '51+']);
    expect(TIME_BUCKETS).toEqual(['le1s', 'le2.5s', 'le4s', 'gt4s']);
  });

  it('accepts net, local, lcp and ready on a page view, in any combination', () => {
    expect(view({ net: '0', local: '16-30', lcp: 'le2.5s', ready: 'le1s' })?.properties).toMatchObject({ net: '0', local: '16-30', lcp: 'le2.5s', ready: 'le1s' });
    expect(view({ lcp: 'gt4s' })?.properties.lcp).toBe('gt4s');
    expect(view({ net: '51+' })).not.toBeNull();
  });

  it('home takes net, local and lcp but not ready', () => {
    expect(view({ net: '2-5', local: '6-15', lcp: 'le1s' }, 'home')).not.toBeNull();
    expect(view({ ready: 'le1s' }, 'home')).toBeNull();
  });

  it('accepts ms on file_accepted and result_ready only', () => {
    expect(on('tool_file_accepted', { ms: 'le4s' })?.properties.ms).toBe('le4s');
    expect(on('tool_result_ready', { ms: 'gt4s' })).not.toBeNull();
    expect(on('tool_operation_started', { ms: 'le1s' })).toBeNull();
    expect(on('tool_page_viewed', { ms: 'le1s' })).toBeNull();
  });

  it('keeps each measure on its own event', () => {
    for (const k of ['net', 'local']) expect(on('tool_result_ready', { [k]: '0' })).toBeNull();
    expect(on('tool_file_accepted', { lcp: 'le1s' })).toBeNull();
    expect(on('tool_file_accepted', { ready: 'le1s' })).toBeNull();
  });

  it('rejects a value off its list, a raw number, or the other list', () => {
    expect(view({ net: '7' })).toBeNull();
    expect(view({ net: 3 })).toBeNull();
    expect(view({ net: 'le1s' })).toBeNull();
    expect(view({ lcp: '0' })).toBeNull();
    expect(view({ lcp: 1234 })).toBeNull();
    expect(on('tool_result_ready', { ms: '1-5' })).toBeNull();
  });

  it('names the counter field: perf for views, ms for the two timings, dashes for the absent', () => {
    expect(usageMeasureField(view({ visit: 'week', net: '1', local: '16-30', lcp: 'le2.5s', ready: 'le1s' })!)).toBe('perf:sign:week:1:16-30:le2.5s:le1s');
    expect(usageMeasureField(view({ lcp: 'gt4s' })!)).toBe('perf:sign:-:-:-:gt4s:-');
    expect(usageMeasureField(on('tool_file_accepted', { ms: 'le4s' })!)).toBe('ms:tool_file_accepted:merge:le4s');
    expect(usageMeasureField(on('tool_result_ready', { ms: 'gt4s' })!)).toBe('ms:tool_result_ready:merge:gt4s');
  });

  it('names no field when an event carries no measure', () => {
    expect(usageMeasureField(view({ visit: 'new' })!)).toBeUndefined(); // a visit alone is not a measure
    expect(usageMeasureField(on('tool_result_ready', {})!)).toBeUndefined();
  });

  it('a full page view fits the 2048-byte cap with room to spare', () => {
    const body = JSON.stringify({ name: 'tool_page_viewed', properties: { tool: 'highlight-pdf', build: '08e10cf', first: true, nav: 'back_forward', visit: 'month', net: '31-50', local: '16-30', lcp: 'le2.5s', ready: 'le2.5s' } });
    expect(body.length).toBeLessThan(400);
    expect(parseUsageEvent(JSON.parse(body))).not.toBeNull();
  });
});

describe('worker_downloads (MEM-45)', () => {
  const w = (p: Record<string, unknown>, tool: unknown = 'sign') => ({ name: 'worker_downloads', properties: { tool, ...p } });
  it.each([
    ['one kind', { install: '2-5' }],
    ['every kind', { install: '1', update: '2-5', addtool: '6-10', refresh: '11-20', forwarded: '81+' }],
    ['unmeasured alone', { unmeasured: true }],
    ['counts with unmeasured', { refresh: '1', unmeasured: true }],
  ])('accepts %s', (_l, p) => {
    expect(parseUsageEvent(w(p))).toEqual(w(p));
  });
  it.each(DOWNLOAD_BUCKETS.map((b) => [b]))('accepts bucket %s', (b) => {
    expect(parseUsageEvent(w({ update: b }))).not.toBeNull();
  });
  it('accepts the home page as the tool', () => {
    expect(parseUsageEvent(w({ install: '1' }, 'home'))).not.toBeNull();
  });
  it.each([
    ['no count and no unmeasured', {}],
    ['a bucket off the list', { install: '3' }],
    ['a number', { install: 3 }],
    ['an unknown kind', { other: '1' }],
    ['unmeasured false', { unmeasured: false }],
    ['a source', { install: '1', source: 'pick' }],
    ['first', { install: '1', first: true }],
    ['a build', { install: '1', build: 'abcdef1' }],
    ['a visit', { install: '1', visit: 'new' }],
  ])('rejects %s', (_l, p) => {
    expect(parseUsageEvent(w(p))).toBeNull();
  });
  it('rejects an unknown tool', () => {
    expect(parseUsageEvent(w({ install: '1' }, 'nope'))).toBeNull();
  });
  it.each(['tool_page_viewed', 'tool_file_accepted'])('keeps the properties off %s', (name) => {
    expect(parseUsageEvent({ name, properties: { tool: 'sign', install: '1' } })).toBeNull();
    expect(parseUsageEvent({ name, properties: { tool: 'sign', unmeasured: true } })).toBeNull();
  });
  it('does not make home a tool for other events', () => {
    expect(parseUsageEvent({ name: 'tool_file_accepted', properties: { tool: 'home' } })).toBeNull();
  });
  it('files under no page or measure counter', () => {
    const e = parseUsageEvent(w({ install: '1' }))!;
    expect(usagePageField(e)).toBeUndefined();
    expect(usageMeasureField(e)).toBeUndefined();
  });
});

describe('tool_file_size (PDK-165)', () => {
  const f = (p: Record<string, unknown>, tool: unknown = 'redact') => ({ name: 'tool_file_size', properties: { tool, ...p } });
  const base = { size: 'under_10mb', pages: '2_10' };
  it.each([
    ['size and pages', base],
    ['with memory', { ...base, memory: 'up_to_8gb' }],
    ['with build, first, nav and source', { ...base, build: 'abcdef1', first: true, nav: 'reload', source: 'pick' }],
  ])('accepts %s', (_l, p) => {
    expect(parseUsageEvent(f(p))).toEqual(f(p));
  });
  it.each(PAGE_BANDS.map((b) => [b]))('accepts pages %s', (b) => {
    expect(parseUsageEvent(f({ ...base, pages: b }))).not.toBeNull();
  });
  it.each(MEMORY_BANDS.map((b) => [b]))('accepts memory %s', (b) => {
    expect(parseUsageEvent(f({ ...base, memory: b }))).not.toBeNull();
  });
  it.each([
    ['no size', { pages: '1' }],
    ['no pages', { size: 'under_1mb' }],
    ['a size off the list', { ...base, size: '5mb' }],
    ['a number of pages', { ...base, pages: 12 }],
    ['pages off the list', { ...base, pages: '3' }],
    ['memory off the list', { ...base, memory: '8' }],
    ['a from', { ...base, source: 'handoff', from: 'merge' }],
    ['a visit', { ...base, visit: 'new' }],
    ['a since', { ...base, since: 'week' }],
    ['tools', { ...base, tools: '1', firsttool: 'redact' }],
    ['net', { ...base, net: '1' }],
    ['lcp', { ...base, lcp: 'le1s' }],
    ['ready', { ...base, ready: 'le1s' }],
    ['ms', { ...base, ms: 'le1s' }],
    ['unmeasured', { ...base, unmeasured: true }],
    ['a download count', { ...base, install: '1' }],
  ])('rejects %s', (_l, p) => {
    expect(parseUsageEvent(f(p))).toBeNull();
  });
  it('rejects the home page and an unknown tool', () => {
    expect(parseUsageEvent(f(base, 'home'))).toBeNull();
    expect(parseUsageEvent(f(base, 'nope'))).toBeNull();
  });
  it.each(['tool_file_accepted', 'tool_page_viewed', 'worker_downloads'])('keeps size, pages and memory off %s', (name) => {
    for (const p of [{ size: 'under_1mb' }, { pages: '1' }, { memory: 'up_to_2gb' }]) {
      expect(parseUsageEvent({ name, properties: { tool: 'redact', ...p } })).toBeNull();
    }
  });
  it('files under no page or measure counter', () => {
    const e = parseUsageEvent(f({ ...base, first: true, nav: 'reload' }))!;
    expect(usageMeasureField(e)).toBeUndefined();
  });
});

describe('Redact\'s check of the saved copy (PDK-181)', () => {
  const e = (name: string, p: Record<string, unknown>, tool: unknown = 'redact') => ({ name, properties: { tool, ...p } });
  const check = (p: Record<string, unknown>) => e('tool_check_result', p);
  const hold = (p: Record<string, unknown>) => e('tool_hold_answer', p);
  const all = { why_word: true, why_box: true, why_structure: true, why_detail: true };
  it.each([
    ['clean', check({ result: 'clean' })],
    ['unchecked', check({ result: 'unchecked' })],
    ['held for one reason', check({ result: 'held', why_word: true })],
    ['a time band (PDK-226)', check({ result: 'clean', ms: 'gt4s' })],
    ['held for every reason, with build, first and source', check({ result: 'held', ...all, build: 'abcdef1', first: true, source: 'pick' })],
    ['fix', hold({ answer: 'fix', why_box: true })],
    ['anyway', hold({ answer: 'anyway', ...all })],
    ['neither', hold({ answer: 'neither', why_detail: true })],
  ])('accepts %s', (_l, event) => {
    expect(parseUsageEvent(event)).toEqual(event);
  });
  it.each([
    ['no result', check({})],
    ['a result off the list', check({ result: 'Zebrafish' })],
    ['held with no reason', check({ result: 'held' })],
    ['clean with a reason', check({ result: 'clean', why_word: true })],
    ['a reason carrying text', check({ result: 'held', why_word: 'Zebrafish' })],
    ['a reason carrying a count', check({ result: 'held', why_word: 3 })],
    ['a reason off the list', check({ result: 'held', why_word: true, why_page: true })],
    ['an answer on a result', check({ result: 'held', why_word: true, answer: 'fix' })],
    ['no answer', hold({ why_word: true })],
    ['an answer off the list', hold({ answer: 'stale', why_word: true })],
    ['an answer with no reason', hold({ answer: 'fix' })],
    ['a source on an answer', hold({ answer: 'fix', why_word: true, source: 'pick' })],
    ['a result on an answer', hold({ answer: 'fix', why_word: true, result: 'held' })],
    ['a file size', check({ result: 'clean', size: 'under_1mb', pages: '1' })],
    ['an exact time', check({ result: 'clean', ms: 3210 })],
    ['a time on an answer', hold({ answer: 'fix', why_word: true, ms: 'le1s' })],
    ['a result on another event', e('tool_result_ready', { result: 'clean' })],
    ['a reason on another event', e('tool_result_ready', { why_word: true })],
    ['an answer on another event', e('tool_file_accepted', { answer: 'fix' })],
    ['the home page', e('tool_check_result', { result: 'clean' }, 'home')],
  ])('rejects %s', (_l, event) => {
    expect(parseUsageEvent(event)).toBeNull();
  });
});

describe('tool_save_timing', () => {
  const f = (p: Record<string, unknown>) => ({ name: 'tool_save_timing', properties: { tool: 'redact', ...p } });
  const base = { size: 'under_10mb', pages: '11_50', covered: '2_10', boxes: '2-5' };
  it.each([
    ['the required bands alone', base],
    ['every property', { ...base, build: 'abcdef1', first: true, source: 'pick', t_load: 'le250ms', t_open: 'le1s', t_draw: 'le2.5s', t_encode: 'le4s', t_finish: 'le10s', t_check: 'gt10s', memory: 'up_to_8gb', cores: 'over_8', has_blur: true, has_delete: true, picture_only: true, was_hidden: true }],
  ])('accepts %s', (_l, p) => {
    expect(parseUsageEvent(f(p))).toEqual(f(p));
  });
  it.each([...STAGE_BANDS])('accepts a step of %s', (band) => {
    expect(parseUsageEvent(f({ ...base, t_draw: band }))).not.toBeNull();
  });
  it.each([...CORE_BANDS])('accepts cores %s', (band) => {
    expect(parseUsageEvent(f({ ...base, cores: band }))).not.toBeNull();
  });
  it.each([
    ['no size', { pages: '1', covered: '1', boxes: '1' }],
    ['no covered', { size: 'under_1mb', pages: '1', boxes: '1' }],
    ['no boxes', { size: 'under_1mb', pages: '1', covered: '1' }],
    ['an exact time', { ...base, t_draw: 1234 }],
    ['a time off the list', { ...base, t_draw: 'gt4s' }],
    ['an exact box count', { ...base, boxes: 3 }],
    ['cores off the list', { ...base, cores: '8' }],
    ['a false flag', { ...base, has_blur: false }],
    ['a file name', { ...base, name: 'a.pdf' }],
    ['ms', { ...base, ms: 'le1s' }],
  ])('rejects %s', (_l, p) => {
    expect(parseUsageEvent(f(p))).toBeNull();
  });
  it.each([
    ['t_load', 'le1s'], ['t_check', 'le1s'], ['covered', '1'], ['boxes', '1'], ['cores', 'up_to_2'],
    ['has_blur', true], ['has_delete', true], ['picture_only', true], ['was_hidden', true],
  ])('keeps %s off every other event', (key, value) => {
    expect(parseUsageEvent({ name: 'tool_file_size', properties: { tool: 'redact', size: 'under_1mb', pages: '1', [key]: value } })).toBeNull();
    expect(parseUsageEvent({ name: 'tool_result_ready', properties: { tool: 'redact', [key]: value } })).toBeNull();
  });
});
