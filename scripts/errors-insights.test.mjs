import { describe, expect, it } from 'vitest';
import {
  RISING,
  failuresByBuild,
  pageStartsByTool,
  parseDayReplies,
  sliceWindow,
  toolRates,
} from './errors-insights.mjs';

const flat = (obj) => Object.entries(obj).flatMap(([k, v]) => [k, String(v)]);
const ok = (result) => ({ result });

// Builds replies in errors-read.mjs order for the given days (newest first): events, usage, maintenance total,
// usageTotal, rejects, rejectsTotal.
function build(days) {
  const n = days.length;
  const replies = [];
  for (let i = 0; i < n; i++) replies.push(ok(null)); // events
  for (const d of days) replies.push(ok(flat(d.usage || {})));
  for (let i = 0; i < n; i++) replies.push(ok(null)); // maintenance total
  for (const d of days) replies.push(ok(d.usageTotal == null ? null : String(d.usageTotal)));
  for (const d of days) replies.push(ok(flat(d.rejects || {})));
  for (const d of days) replies.push(ok(d.rejectsTotal == null ? null : String(d.rejectsTotal)));
  return replies;
}

const day = (d, o = {}) => ({
  day: d,
  usage: new Map(Object.entries(o.usage || {})),
  usageTotal: 0,
});

describe('parseDayReplies', () => {
  it('reads the layout, newest first', () => {
    const replies = build([
      { usage: { 'tool_operation_failed|redact': 2 }, usageTotal: 9, rejects: { 'oversize|e': 1 }, rejectsTotal: 4 },
      { usage: { 'tool_operation_failed|sign': 1 }, usageTotal: 4 },
    ]);
    const out = parseDayReplies(replies, ['2026-10-02', '2026-10-01']);
    expect(out.map((d) => d.day)).toEqual(['2026-10-02', '2026-10-01']);
    expect(out[0].usage.get('tool_operation_failed|redact')).toBe(2);
    expect(out[0].usageTotal).toBe(9);
    expect(out[0].rejects.get('oversize|e')).toBe(1);
    expect(out[0].rejectsTotal).toBe(4);
    expect(out[1].usage.get('tool_operation_failed|sign')).toBe(1);
    expect(out[1].usageTotal).toBe(4);
  });

  it('tolerates null, empty, odd and short replies', () => {
    const out = parseDayReplies([null, { result: null }, undefined], ['d1', 'd2']);
    expect(out).toHaveLength(2);
    expect(out[0].usage.size).toBe(0);
    expect(out[1].usageTotal).toBe(0);
    expect(parseDayReplies([], ['d1'])[0].rejectsTotal).toBe(0);
    expect(() => parseDayReplies(undefined, ['d1'])).not.toThrow();
  });

  it('drops a dangling field of an odd-length array and zeroes a bad count', () => {
    const replies = [ok(null), ok(['t|x', 'nope', 'dangling']), ok(null), ok('7'), ok(['a', '2']), ok('zz')];
    const [d] = parseDayReplies(replies, ['d1']);
    expect([...d.usage]).toEqual([['t|x', 0]]);
    expect(d.usageTotal).toBe(7);
    expect(d.rejects.get('a')).toBe(2);
    expect(d.rejectsTotal).toBe(0);
  });
});

describe('page-load counters are not runs', () => {
  it('a once: field never adds to a tool\'s run counts', () => {
    const hist = day('d1', {});
    const usage = { 'tool_operation_started|a': 3, 'tool_operation_failed|a': 3, 'once:tool_operation_started|a': 50, 'once:tool_operation_failed|a': 40 };
    const [row] = toolRates([day('d2', { usage }), hist], 1);
    expect(row.window).toEqual({ accepted: 0, started: 3, ready: 0, failed: 3 });
  });
});

describe('toolRates', () => {
  const win = day('d2', {
    usage: {
      'tool_file_accepted|redact': 54, 'tool_operation_started|redact': 21, 'tool_result_ready|redact': 10, 'tool_operation_failed|redact': 11,
      'tool_file_accepted|unlock': 4, 'tool_operation_started|unlock': 9, 'tool_result_ready|unlock': 2, 'tool_operation_failed|unlock': 7,
      'tool_file_accepted|protect': 3, 'tool_operation_started|protect': 4, 'tool_result_ready|protect': 4,
      'tool_file_accepted|sign': 2,
    },
  });
  const hist = day('d1', {
    usage: {
      'tool_operation_started|redact': 40, 'tool_operation_failed|redact': 4,
      'tool_operation_started|unlock': 20, 'tool_operation_failed|unlock': 12,
      'tool_operation_started|protect': 10,
    },
  });
  const by = (rows, t) => rows.find((r) => r.tool === t);

  it('exports the defaults', () => {
    expect(RISING).toEqual({ factor: 2, minFailed: 3, minBaselineStarts: 5, noBaselineRate: 0.2 });
  });

  it('flags redact against its baseline and sorts by failed', () => {
    const rows = toolRates([win, hist], 1);
    expect(rows.map((r) => r.tool)).toEqual(['redact', 'unlock', 'protect', 'sign']);
    const r = by(rows, 'redact');
    expect(r.window).toEqual({ accepted: 54, started: 21, ready: 10, failed: 11 });
    expect(r.baseline).toEqual({ accepted: 0, started: 40, ready: 0, failed: 4 });
    expect(r.rate).toBeCloseTo(11 / 21);
    expect(r.baselineRate).toBeCloseTo(0.1);
    expect(r.flag).toBe(true);
    expect(r.why).toBe('failed 11 of 21 started (52%), 5.2x the earlier 10%');
  });

  it('does not flag a tool that is merely as bad as usual', () => {
    const r = by(toolRates([win, hist], 1), 'unlock'); // 7/9 vs 12/20
    expect(r.flag).toBe(false);
  });

  it('does not flag a quiet tool or failures below minFailed', () => {
    const rows = toolRates([day('d2', { usage: { 'tool_operation_started|a': 3, 'tool_operation_failed|a': 2, 'tool_file_accepted|b': 5 } }), hist], 1);
    expect(by(rows, 'a').flag).toBe(false);
    expect(by(rows, 'b').flag).toBe(false);
    expect(by(rows, 'protect')).toBeUndefined();
  });

  it('flags failures with no history, and says so', () => {
    const r = by(toolRates([win], 1), 'redact');
    expect(r.baseline).toBeNull();
    expect(r.baselineRate).toBeNull();
    expect(r.flag).toBe(true);
    expect(r.why).toBe('failed 11, no earlier history to compare');
    expect(by(toolRates([win], 1), 'protect').flag).toBe(false);
  });

  it('flags failures when the history never started the tool', () => {
    const r = by(toolRates([win, day('d1')], 1), 'redact');
    expect(r.baselineRate).toBeNull();
    expect(r.flag).toBe(true);
  });

  it('handles started 0 with failures', () => {
    const w = day('d2', { usage: { 'tool_operation_failed|x': 4 } });
    const r = toolRates([w, hist], 1)[0];
    expect(r.rate).toBeNull();
    expect(r.flag).toBe(true);
    expect(r.why).toContain('failed 4');
    expect(r.why).toContain('no starts');
  });

  it('honours opts', () => {
    const rows = toolRates([win, hist], 1, { minFailed: 20 });
    expect(by(rows, 'redact').flag).toBe(false);
  });

  it('sorts ties by tool name', () => {
    const w = day('d2', { usage: { 'tool_operation_failed|b': 1, 'tool_operation_failed|a': 1 } });
    expect(toolRates([w], 1).map((r) => r.tool)).toEqual(['a', 'b']);
  });
});

describe('sliceWindow', () => {
  // A reply is { result }; tag each so the layout can be read back: six blocks of one reply per day.
  const layout = (n) => {
    const r = [];
    for (const block of ['events', 'usage', 'mtotal', 'utotal', 'rejects', 'rtotal']) for (let i = 0; i < n; i++) r.push({ result: `${block}${i}` });
    return r;
  };
  it('keeps the first n days of every block, in the layout a window of n days would have fetched', () => {
    expect(sliceWindow(layout(5), 5, 2)).toEqual(layout(2));
  });
  it('is the identity when the window is the whole fetch', () => {
    expect(sliceWindow(layout(3), 3, 3)).toEqual(layout(3));
  });
  it('tolerates short or non-array replies', () => {
    expect(sliceWindow(undefined, 3, 2)).toHaveLength(6 * 2);
    // A consumer destructures `{ result }`, so a missing reply must come back as an empty one, not undefined.
    expect(sliceWindow([], 3, 2).every((x) => x && x.result === null)).toBe(true);
  });
});

describe('toolRates, baselines that cannot be trusted', () => {
  const by = (rows, t) => rows.find((r) => r.tool === t);
  const u = (started, failed) => ({ 'tool_operation_started|t': started, 'tool_operation_failed|t': failed });

  it('a baseline of a few starts is too thin to compare: a low failure rate is not flagged', () => {
    const rows = toolRates([day('w', { usage: u(1000, 3) }), day('h', { usage: u(1, 0) })], 1);
    const r = by(rows, 't');
    expect(r.baselineRate).toBeNull();
    expect(r.flag).toBe(false);
    expect(r.why).toContain('too thin (1 start)');
  });
  it('without a usable baseline, a high failure rate still flags', () => {
    const r = by(toolRates([day('w', { usage: u(10, 5) }), day('h', { usage: u(2, 0) })], 1), 't');
    expect(r.flag).toBe(true);
  });
  it('without any history, 3 failures in 1000 is not flagged but 3 in 10 is', () => {
    expect(by(toolRates([day('w', { usage: u(1000, 3) })], 1), 't').flag).toBe(false);
    expect(by(toolRates([day('w', { usage: u(10, 3) })], 1), 't').flag).toBe(true);
  });
  it('a baseline with starts and no failures flags new failures, and says none failed earlier', () => {
    const r = by(toolRates([day('w', { usage: u(100, 3) }), day('h', { usage: u(20, 0) })], 1), 't');
    expect(r.flag).toBe(true);
    expect(r.why).toContain('none failed earlier');
  });
  it('failures with no starts in the window flag against a real baseline', () => {
    const r = by(toolRates([day('w', { usage: u(0, 4) }), day('h', { usage: u(20, 2) })], 1), 't');
    expect(r.flag).toBe(true);
    expect(r.why).toContain('no starts recorded');
  });
});

describe('DEBT-44: rejects and build-stamped usage', () => {
  it('failuresByBuild reads a dash as unstamped and a fourth part as a source, not a build', () => {
    const lines = failuresByBuild([day('d1', { usage: { 'tool_operation_failed|redact|08e10cf|restore': 3, 'tool_operation_failed|redact|-|restore': 2, 'pg:tool_operation_failed|redact|restore|-|-|-': 5 } })], 1);
    expect(lines).toEqual(['redact: failed 5 (08e10cf 3, unstamped 2)']);
  });
  it('toolRates sums stamped and unstamped usage into one tool', () => {
    const rows = toolRates([day('d1', { usage: { 'tool_operation_started|redact': 6, 'tool_operation_started|redact|08e10cf': 4, 'tool_operation_failed|redact|08e10cf': 3, 'tool_operation_failed|redact': 2 } })], 1);
    expect(rows.map((r) => r.tool)).toEqual(['redact']);
    expect(rows[0].window).toMatchObject({ started: 10, failed: 5 });
  });

  it('failuresByBuild lists stamped builds and unstamped, only for tools that failed', () => {
    const lines = failuresByBuild([day('d1', { usage: { 'tool_operation_failed|redact|08e10cf': 3, 'tool_operation_failed|redact': 2, 'tool_operation_failed|sign|aaaaaaa': 1, 'tool_operation_started|merge': 9 } })], 1);
    expect(lines).toEqual(['redact: failed 5 (08e10cf 3, unstamped 2)', 'sign: failed 1 (aaaaaaa 1)']);
    expect(failuresByBuild([day('d1')], 1)).toEqual([]);
  });

  it('pageStartsByTool says how the page loads that opened a file started, newest window only (DEBT-57)', () => {
    const days = [
      day('d1', { usage: { 'nav:tool_file_accepted|redact|reload': 150, 'nav:tool_file_accepted|redact|navigate': 20, 'nav:tool_operation_started|redact|reload': 9, 'tool_file_accepted|redact': 178 } }),
      day('d0', { usage: { 'nav:tool_file_accepted|redact|navigate': 5, 'nav:tool_file_accepted|merge|back_forward': 2 } }),
    ];
    expect(pageStartsByTool(days, 1)).toEqual(['redact: reload 150, navigate 20']);
    expect(pageStartsByTool(days, 2)).toEqual(['merge: back_forward 2', 'redact: reload 150, navigate 25']);
    expect(pageStartsByTool([day('d1')], 1)).toEqual([]);
  });

  it('pageStartsByTool also reads the nav slot of the pg field newer builds send (DEBT-58)', () => {
    const days = [day('d1', { usage: { 'pg:tool_file_accepted|redact|restore|-|reload|-': 4, 'pg:tool_file_accepted|redact|pick|-|-|-': 2, 'pg:tool_page_viewed|redact|-|-|reload|week': 9, 'nav:tool_file_accepted|redact|reload': 1 } })];
    expect(pageStartsByTool(days, 1)).toEqual(['redact: reload 5']);
  });
});
