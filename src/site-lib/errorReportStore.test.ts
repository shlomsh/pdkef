import { describe, expect, it } from 'vitest';
import {
  DAILY_CAP,
  REJECT_DAILY_CAP,
  USAGE_DAILY_CAP,
  capCommands,
  dropCommands,
  rejectCapCommands,
  rejectCommands,
  rejectReason,
  countCommands,
  dayKey,
  engineBucket,
  eventCommands,
  fingerprintField,
  readEnv,
  usageCapCommands,
  withDayExpiry,
  usageCommands,
} from './errorReportStore.js';

const report = {
  area: 'drafts',
  name: 'TypeError',
  stack: ['Tool.abc123.js:10:5', 'Base.def456.js:3:9'],
  step: 'export',
  tool: '/sign/',
  installed: false,
  sw: true,
  age: 'under_1m',
  actions: [],
} as const;

describe('engineBucket', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 26_6 like Mac OS X) AppleWebKit/605.1.15 Version/26.6 Mobile/15E148 Safari/604.1', 'ios-26'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1', 'ios-26'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', 'ios-17'],
    // DEBT-57: an iPhone browser that is not Safari is named, since it carries no Version/ to read.
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.7339.122 Mobile/15E148 Safari/604.1', 'ios-chrome-18+'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.7339.122 Mobile/15E148 Safari/604.1', 'ios-chrome-16'],
    ['Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 CriOS/126.0.0.0 Mobile/15E148', 'ios-chrome-17'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/390.0.812345678 Mobile/15E148 Safari/604.1', 'ios-google-18+'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/140.0 Mobile/15E148 Safari/605.1.15', 'ios-firefox-18+'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 EdgiOS/140.0.3485.54 Mobile/15E148 Safari/605.1.15', 'ios-edge-18+'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22H31 Instagram 400.0.0.0', 'ios-app-18+'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]', 'ios-app-17'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15', 'safari-18'],
    ['Mozilla/5.0 (Windows NT 10.0; rv:130.0) Gecko/20100101 Firefox/130.0', 'firefox-130'],
    ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36 Edg/128.0.0.0', 'chromium-128'],
    ['curl/8.0', 'other'],
    ['', 'other'],
  ])('%s', (ua, expected) => expect(engineBucket(ua)).toBe(expected));
});

describe('dayKey', () => {
  it('is the UTC date', () => {
    expect(dayKey(new Date('2026-10-01T23:59:59-05:00'))).toBe('2026-10-02');
  });
});

describe('commands', () => {
  it('splits the cap step from the count step and joins them', () => {
    expect(capCommands('2026-10-01')).toEqual([['INCR', 'errors:total:2026-10-01']]);
    expect(countCommands(report, 'ios-26', '2026-10-01')).toEqual([
      ['HINCRBY', 'errors:2026-10-01', 'drafts|TypeError|Tool.abc123.js:10:5|export|ios-26', 1],
      ['EXPIRE', 'errors:2026-10-01', 7776000],
      [
        'HSET',
        'errors:sample:2026-10-01',
        'drafts|TypeError|Tool.abc123.js:10:5|export|ios-26',
        JSON.stringify({ stack: report.stack, step: 'export', tool: '/sign/', installed: false, sw: true, age: 'under_1m', actions: [], engine: 'ios-26' }),
      ],
      ['EXPIRE', 'errors:sample:2026-10-01', 7776000],
    ]);
    expect(DAILY_CAP).toBe(1000);
  });
});

describe('message and chain in the sample (PDK-147)', () => {
  const sampleOf = (r: object) =>
    JSON.parse(countCommands(r as typeof report, 'ios-26', '2026-10-01').find((c) => c[0] === 'HSET')![3] as string);
  it('keeps both when present, and leaves them out of the fingerprint', () => {
    const rich = { ...report, message: 'undefined is not a function', chain: ['Error: inner'] };
    expect(sampleOf(rich)).toMatchObject({ message: 'undefined is not a function', chain: ['Error: inner'] });
    expect(fingerprintField(rich, 'ios-26')).toBe(fingerprintField(report, 'ios-26'));
    expect(countCommands(rich, 'ios-26', '2026-10-01')[0]).toEqual(countCommands(report, 'ios-26', '2026-10-01')[0]);
  });
  it('writes neither key when absent', () => {
    expect(sampleOf(report)).not.toHaveProperty('message');
    expect(sampleOf(report)).not.toHaveProperty('chain');
  });
});

describe('actions in the sample', () => {
  const actions = ['add_files', 'clear_all', 'add_files'] as const;
  const fieldOf = (cmds: readonly (readonly unknown[])[], name: string) => cmds.filter((c) => c[0] === name);

  it('stores the actions exactly, oldest first', () => {
    const [hset] = fieldOf(countCommands({ ...report, actions }, 'ios-26', '2026-10-01'), 'HSET');
    expect(JSON.parse(hset[3] as string).actions).toEqual(['add_files', 'clear_all', 'add_files']);
  });

  it('shares one count field and one sample field across different actions', () => {
    const a = countCommands({ ...report, actions: ['add_files'] }, 'ios-26', '2026-10-01');
    const b = countCommands({ ...report, actions }, 'ios-26', '2026-10-01');
    expect(fieldOf(a, 'HINCRBY')[0][2]).toBe(fieldOf(b, 'HINCRBY')[0][2]);
    expect(fieldOf(a, 'HSET')[0][2]).toBe(fieldOf(b, 'HSET')[0][2]);
    expect(fieldOf(a, 'HSET')[0][3]).not.toBe(fieldOf(b, 'HSET')[0][3]);
  });
});

describe('translated in the sample', () => {
  const sampleOf = (r: object) =>
    JSON.parse(countCommands(r as typeof report, 'ios-26', '2026-10-01').find((c) => c[0] === 'HSET')![3] as string);
  it('keeps translated: true so the daily read can show it (SIGN-40)', () => {
    expect(sampleOf({ ...report, translated: true }).translated).toBe(true);
  });
  it('leaves it out when the report has none', () => {
    expect('translated' in sampleOf(report)).toBe(false);
  });
});

describe('open facts in the sample (PDK-144)', () => {
  const open = { size: 'over_50mb', bytes: 'not_sent', hidden: 'no', online: 'yes' };
  const cmds = (r: object) => countCommands(r as typeof report, 'ios-26', '2026-10-01');
  const fieldOf = (c: readonly (readonly unknown[])[], name: string) => c.filter((x) => x[0] === name);
  it('keeps open in the sample and leaves the count field unchanged', () => {
    const withOpen = cmds({ ...report, open });
    const sample = JSON.parse(withOpen.find((c) => c[0] === 'HSET')![3] as string);
    expect(sample.open).toEqual(open);
    expect(fieldOf(withOpen, 'HINCRBY')[0][2]).toBe(fieldOf(cmds(report), 'HINCRBY')[0][2]);
    expect(fieldOf(withOpen, 'HSET')[0][2]).toBe(fieldOf(cmds(report), 'HSET')[0][2]);
  });
  it('leaves it out when the report has none', () => {
    expect('open' in JSON.parse(cmds(report).find((c) => c[0] === 'HSET')![3] as string)).toBe(false);
  });
});

describe('diary in the sample (PDK-146)', () => {
  const cmds = (r: object) => countCommands(r as typeof report, 'ios-26', '2026-10-01');
  it('keeps the diary in the sample and out of the fingerprint', () => {
    const withDiary = cmds({ ...report, diary: 'open_new.0 open_stall.4' });
    const sample = JSON.parse(withDiary.find((c) => c[0] === 'HSET')![3] as string);
    expect(sample.diary).toBe('open_new.0 open_stall.4');
    expect(withDiary.find((c) => c[0] === 'HINCRBY')![2]).toBe(cmds(report).find((c) => c[0] === 'HINCRBY')![2]);
    expect(fingerprintField({ ...report, diary: 'open_new.0' } as typeof report, 'e')).toBe(fingerprintField(report, 'e'));
  });
  it('leaves it out when the report has none', () => {
    expect('diary' in JSON.parse(cmds(report).find((c) => c[0] === 'HSET')![3] as string)).toBe(false);
  });
});

describe('build in the sample', () => {
  const sampleOf = (r: object) =>
    JSON.parse(countCommands(r as typeof report, 'ios-26', '2026-10-01').find((c) => c[0] === 'HSET')![3] as string);
  it('is stored when the report has one, and omitted otherwise', () => {
    expect(sampleOf({ ...report, build: 'abc1234' }).build).toBe('abc1234');
    expect('build' in sampleOf(report)).toBe(false);
  });
  it('does not change the fingerprint field', () => {
    expect(fingerprintField({ ...report, build: 'abc1234' } as never, 'ios-26')).toBe(fingerprintField(report as never, 'ios-26'));
  });
});

describe('readEnv', () => {
  it('accepts either variable family and nothing partial', () => {
    expect(readEnv({ KV_REST_API_URL: 'https://a/', KV_REST_API_TOKEN: 't' })).toEqual({ url: 'https://a', token: 't' });
    expect(readEnv({ UPSTASH_REDIS_REST_URL: 'https://b', UPSTASH_REDIS_REST_TOKEN: 'u' })).toEqual({ url: 'https://b', token: 'u' });
    expect(readEnv({ KV_REST_API_URL: 'https://a' })).toBeNull();
    expect(readEnv({})).toBeNull();
  });
});

describe('eventCommands', () => {
  it('counts one field under the day, with no sample', () => {
    const event = { name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'not_started' } } as const;
    expect(eventCommands(event, 'ios-17', '2026-10-01')).toEqual([
      ['HINCRBY', 'events:2026-10-01', 'sign_form_detection|failure|not_started|ios-17', 1],
      ['EXPIRE', 'events:2026-10-01', 90 * 24 * 60 * 60],
    ]);
  });
});

describe('eventCommands missing input', () => {
  it('ends the not_started field with the missing input, before the engine', () => {
    const event = { name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'not_started', missing: 'document' } } as const;
    expect(eventCommands(event, 'chromium-158', '2026-10-01')[0]).toEqual([
      'HINCRBY', 'events:2026-10-01', 'sign_form_detection|failure|not_started|document|chromium-158', 1,
    ]);
  });
});

describe('eventCommands page kind', () => {
  it('counts a detection success with its page kind in the field', () => {
    const event = { name: 'sign_form_detection', properties: { outcome: 'success', field_count_bucket: 'none', page_kind: 'vector' } } as const;
    expect(eventCommands(event, 'ios-17', '2026-10-01')[0]).toEqual([
      'HINCRBY',
      'events:2026-10-01',
      'sign_form_detection|success|none|vector|ios-17',
      1,
    ]);
  });
});

describe('usage commands', () => {
  it('counts a day total apart from errors, then one field under the day', () => {
    expect(USAGE_DAILY_CAP).toBe(2400);
    expect(usageCapCommands('2026-10-01')).toEqual([['INCR', 'usage:total:2026-10-01']]);
    const event = { name: 'tool_result_ready', properties: { tool: 'merge' } } as const;
    expect(usageCommands(event, '2026-10-01')).toEqual([
      ['HINCRBY', 'usage:2026-10-01', 'tool_result_ready|merge', 1],
      ['EXPIRE', 'usage:2026-10-01', 90 * 24 * 60 * 60],
    ]);
  });

  it('a first event also counts its pg field, before the expiry', () => {
    const event = { name: 'tool_operation_failed', properties: { tool: 'redact', first: true } } as const;
    expect(usageCommands(event, '2026-10-01')).toEqual([
      ['HINCRBY', 'usage:2026-10-01', 'tool_operation_failed|redact', 1],
      ['HINCRBY', 'usage:2026-10-01', 'pg:tool_operation_failed|redact|-|-|-|-', 1],
      ['EXPIRE', 'usage:2026-10-01', 90 * 24 * 60 * 60],
    ]);
  });

  it('a first event with nav, source and visit carries them in the one pg field (DEBT-58)', () => {
    const event = { name: 'tool_file_accepted', properties: { tool: 'redact', build: '7636880', first: true, nav: 'reload', source: 'handoff', from: 'merge' } } as const;
    expect(usageCommands(event, '2026-10-01')).toEqual([
      ['HINCRBY', 'usage:2026-10-01', 'tool_file_accepted|redact|7636880|handoff', 1],
      ['HINCRBY', 'usage:2026-10-01', 'pg:tool_file_accepted|redact|handoff|merge|reload|-', 1],
      ['EXPIRE', 'usage:2026-10-01', 90 * 24 * 60 * 60],
    ]);
  });

  it('a page view carries its visit in pg, and a later event with a source adds no pg field', () => {
    const view = { name: 'tool_page_viewed', properties: { tool: 'sign', first: true, visit: 'week' } } as const;
    expect(usageCommands(view, '2026-10-01').map((c) => c[2])).toEqual([
      'tool_page_viewed|sign',
      'pg:tool_page_viewed|sign|-|-|-|week',
      90 * 24 * 60 * 60,
    ]);
    const later = { name: 'tool_result_ready', properties: { tool: 'sign', source: 'restore' } } as const;
    expect(usageCommands(later, '2026-10-01').map((c) => c[2])).toEqual(['tool_result_ready|sign|-|restore', 90 * 24 * 60 * 60]);
  });
});

describe('withDayExpiry', () => {
  const counting = [['HINCRBY', 'k', 'f', 1]] as const;
  it('puts the total expiry first on the first count of the day only', () => {
    expect(withDayExpiry('errors:total:d', 1, [...counting])).toEqual([['EXPIRE', 'errors:total:d', 7776000], ...counting]);
    expect(withDayExpiry('errors:total:d', 7, [...counting])).toEqual(counting);
  });
});

describe('dropCommands', () => {
  const record = { kind: 'dropped', area: 'drafts', step: 'export', reason: 'ignored', type: 'DOMException', name: 'AbortError', build: '08e10cf' } as const;
  it('counts one field under drops:<day>, with an expiry and no sample', () => {
    expect(dropCommands(record, 'ios-17', '2026-10-01')).toEqual([
      ['HINCRBY', 'drops:2026-10-01', 'drafts|export|ignored|DOMException|AbortError|08e10cf|ios-17|-', 1],
      ['EXPIRE', 'drops:2026-10-01', 90 * 24 * 60 * 60],
    ]);
  });
});

describe('rejectReason', () => {
  it('names oversize by the declared length or the body', () => {
    expect(rejectReason(5000, undefined)).toBe('oversize');
    expect(rejectReason(0, 'x'.repeat(5000))).toBe('oversize');
  });
  it('names unparseable JSON bad_json', () => {
    expect(rejectReason(1, '{')).toBe('bad_json');
  });
  it('classifies valid JSON that no parser accepts by its telling key', () => {
    expect(rejectReason(1, '{"stack":[]}')).toBe('bad_report');
    expect(rejectReason(1, '{"kind":"dropped"}')).toBe('bad_drop');
    expect(rejectReason(1, '{"properties":{}}')).toBe('bad_event');
    expect(rejectReason(1, '{"x":1}')).toBe('bad_other');
    expect(rejectReason(1, '[1]')).toBe('bad_other');
    expect(rejectReason(1, 'null')).toBe('bad_other');
  });
});

describe('reject commands', () => {
  it('counts a day total with its own cap, then one field under rejects:<day>', () => {
    expect(REJECT_DAILY_CAP).toBe(200);
    expect(rejectCapCommands('2026-10-01')).toEqual([['INCR', 'rejects:total:2026-10-01']]);
    expect(rejectCommands('bad_json', 'other', '2026-10-01')).toEqual([
      ['HINCRBY', 'rejects:2026-10-01', 'bad_json|other', 1],
      ['EXPIRE', 'rejects:2026-10-01', 90 * 24 * 60 * 60],
    ]);
  });
});

describe('usage measures (MEM-45)', () => {
  const day = '2026-10-01';
  const ttl = 90 * 24 * 60 * 60;
  it('a page view with measures adds one perf field before the expiry', () => {
    const event = { name: 'tool_page_viewed', properties: { tool: 'merge', visit: 'week', net: '1', local: '16-30', lcp: 'le2.5s', ready: 'le1s' } } as const;
    expect(usageCommands(event, day)).toEqual([
      ['HINCRBY', `usage:${day}`, 'tool_page_viewed|merge', 1],
      ['HINCRBY', `usage:${day}`, 'perf:merge:week:1:16-30:le2.5s:le1s', 1],
      ['EXPIRE', `usage:${day}`, ttl],
    ]);
  });
  it('a timing adds one ms field, after the first-event pg field', () => {
    const event = { name: 'tool_result_ready', properties: { tool: 'merge', first: true, ms: 'le4s' } } as const;
    expect(usageCommands(event, day).map((c) => (c[0] === 'EXPIRE' ? 'EXPIRE' : c[2]))).toEqual([
      'tool_result_ready|merge',
      'pg:tool_result_ready|merge|-|-|-|-',
      'ms:tool_result_ready:merge:le4s',
      'EXPIRE',
    ]);
  });
  it('an event with no measure costs what it did', () => {
    expect(usageCommands({ name: 'tool_page_viewed', properties: { tool: 'merge' } }, day)).toHaveLength(2);
  });
});
