// Pure helpers for the daily usage read: turn the Upstash pipeline replies into per-day data, then
// answer "is a tool failing more than usual?" (errors themselves are read in the analytics host's error tracking, PDK-147).

// factor: how many times its earlier failure rate; minFailed: fewer failures than this never flag;
// minBaselineStarts: an earlier history with fewer starts is too thin to compare against;
// noBaselineRate: with nothing to compare against, flag only when at least this share of runs fails.
export const RISING = { factor: 2, minFailed: 3, minBaselineStarts: 5, noBaselineRate: 0.2 };

const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const pairs = (reply) => {
  const r = reply && reply.result;
  const out = [];
  if (!Array.isArray(r)) return out;
  for (let i = 0; i + 1 < r.length; i += 2) out.push([String(r[i]), r[i + 1]]);
  return out;
};

const countMap = (reply) => new Map(pairs(reply).map(([k, v]) => [k, toNum(v)]));
const getNum = (reply) => toNum(reply && reply.result);

// Reply order, one reply per day in each block: events, usage, maintenance total, usageTotal, rejects, rejectsTotal.
export const BLOCKS = 6;
export function parseDayReplies(replies, keys) {
  const r = Array.isArray(replies) ? replies : [];
  const n = keys.length;
  return keys.map((day, i) => ({
    day,
    usage: countMap(r[n + i]),
    usageTotal: getNum(r[3 * n + i]),
    rejects: countMap(r[4 * n + i]),
    rejectsTotal: getNum(r[5 * n + i]),
  }));
}

// The fetch covers `total` days; the printed window is the first `n`. Returns the replies a fetch of
// just `n` days would have returned, so the existing per-window parsing keeps working unchanged.
export function sliceWindow(replies, total, n) {
  const r = Array.isArray(replies) ? replies : [];
  const out = [];
  // A missing reply comes back as an empty one: consumers destructure `{ result }`.
  const at = (i) => r[i] ?? { result: null };
  for (let block = 0; block < BLOCKS; block++) for (let i = 0; i < n; i++) out.push(at(block * total + i));
  return out;
}

const EVENT_KEY = {
  tool_file_accepted: 'accepted',
  tool_operation_started: 'started',
  tool_result_ready: 'ready',
  tool_operation_failed: 'failed',
};

const emptyTotals = () => ({ accepted: 0, started: 0, ready: 0, failed: 0 });

// A usage field is `event|tool`, `event|tool|build` or with a source after the build; all count toward the tool. `once:` fields
// count page loads, not runs, and are left to errors-read.
function sumByTool(days) {
  const m = new Map();
  for (const d of days) {
    for (const [field, count] of d.usage) {
      if (field.startsWith('once:')) continue;
      const [event, tool] = field.split('|');
      const key = EVENT_KEY[event];
      if (!key || !tool) continue;
      if (!m.has(tool)) m.set(tool, emptyTotals());
      m.get(tool)[key] += count;
    }
  }
  return m;
}

const pct = (x) => `${Math.round(x * 100)}%`;
const multiple = (x) => `${Number(x.toFixed(1))}x`;

export function toolRates(perDay, windowDays, opts = {}) {
  const factor = opts.factor ?? RISING.factor;
  const minFailed = opts.minFailed ?? RISING.minFailed;
  const minBaselineStarts = opts.minBaselineStarts ?? RISING.minBaselineStarts;
  const noBaselineRate = opts.noBaselineRate ?? RISING.noBaselineRate;
  const history = perDay.slice(windowDays);
  const win = sumByTool(perDay.slice(0, windowDays));
  const base = sumByTool(history);
  const rows = [];
  for (const [tool, w] of win) {
    if (!(w.accepted || w.started || w.ready || w.failed)) continue;
    const b = history.length ? base.get(tool) || emptyTotals() : null;
    const rate = w.started > 0 ? w.failed / w.started : null;
    const baselineRate = b && b.started >= minBaselineStarts ? b.failed / b.started : null;
    const cmpRate = w.started === 0 && w.failed >= minFailed ? Infinity : rate;
    const flag =
      w.failed >= minFailed &&
      (baselineRate === null
        ? rate === null || rate >= noBaselineRate
        : cmpRate !== null && cmpRate >= factor * baselineRate);
    const head = w.started > 0 ? `failed ${w.failed} of ${w.started} started (${pct(rate)})` : `failed ${w.failed}, no starts recorded`;
    let why;
    if (baselineRate === null) {
      const gap = !history.length
        ? 'no earlier history to compare'
        : b && b.started > 0
          ? `earlier history too thin (${b.started} start${b.started === 1 ? '' : 's'})`
          : 'no earlier starts to compare';
      why = w.started > 0 ? `failed ${w.failed}, ${gap}` : `failed ${w.failed}, no starts recorded, ${gap}`;
    } else if (baselineRate === 0) {
      why = `${head}, none failed earlier`;
    } else if (rate === null) {
      why = `${head}, earlier ${pct(baselineRate)}`;
    } else {
      why = `${head}, ${multiple(rate / baselineRate)} the earlier ${pct(baselineRate)}`;
    }
    rows.push({ tool, window: w, baseline: b, rate, baselineRate, flag, why });
  }
  rows.sort((a, b) => b.window.failed - a.window.failed || a.tool.localeCompare(b.tool));
  return rows;
}

// How the page loads that opened a file in each tool started (DEBT-57), from `nav:tool_file_accepted|<tool>|<type>`
// fields: `redact: reload 150, navigate 20`, most first. Tells one visitor reloading from many arriving.
export function pageStartsByTool(perDay, windowDays) {
  const tools = new Map();
  for (const d of perDay.slice(0, windowDays)) {
    for (const [field, count] of d.usage) {
      if (!(count > 0)) continue;
      // Older days: `nav:<event>|<tool>|<nav>`; since DEBT-58 the nav rides in `pg:<event>|<tool>|<source>|<from>|<nav>|<visit>`.
      let tool, nav;
      if (field.startsWith('nav:tool_file_accepted|')) [, tool, nav] = field.slice(4).split('|');
      else if (field.startsWith('pg:tool_file_accepted|')) [, tool, , , nav] = field.slice(3).split('|');
      if (!tool || !nav || nav === '-') continue;
      const types = tools.get(tool) ?? new Map();
      types.set(nav, (types.get(nav) ?? 0) + count);
      tools.set(tool, types);
    }
  }
  return [...tools]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([tool, types]) => `${tool}: ${[...types].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, c]) => `${t} ${c}`).join(', ')}`);
}

// Failures per tool in the window, split by the build that stamped them: `redact: failed 5 (08e10cf 3, unstamped 2)`.
export function failuresByBuild(perDay, windowDays) {
  const tools = new Map();
  for (const d of perDay.slice(0, windowDays)) {
    for (const [field, count] of d.usage) {
      if (/^(once|pg|nav):/.test(field)) continue;
      const [event, tool, rawBuild] = field.split('|'); // the 4th part, a source, is never a build
      const build = rawBuild === '-' ? undefined : rawBuild;
      if (event !== 'tool_operation_failed' || !tool || !(count > 0)) continue;
      const builds = tools.get(tool) ?? new Map();
      builds.set(build ?? 'unstamped', (builds.get(build ?? 'unstamped') ?? 0) + count);
      tools.set(tool, builds);
    }
  }
  return [...tools]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([tool, builds]) => {
      const total = [...builds.values()].reduce((a, b) => a + b, 0);
      const parts = [...builds].sort((a, b) => (a[0] === 'unstamped') - (b[0] === 'unstamped') || b[1] - a[1] || a[0].localeCompare(b[0]));
      return `${tool}: failed ${total} (${parts.map(([b, c]) => `${b} ${c}`).join(', ')})`;
    });
}
