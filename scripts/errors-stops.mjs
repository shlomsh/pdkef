// "Where things stopped": groups error reports by the step diary in their sample (PDK-146). Pure: no I/O.
const CHAIN = ['open_new|open_saved', 'pdfjs_req', 'pdfjs_ok', 'doc_req', 'doc_data', 'doc_ok', 'open_ok'].map((c) => c.split('|'));
const HARD = new Set(['doc_req', 'doc_ok', 'open_ok']);
const CONTEXT = { tab_hidden: 'tab hidden', net_off: 'offline', sw_new: 'new version' };
const NO_DIARY = 'no diary (older page)';

function where(step, diary) {
  if (diary == null) return `${step}: ${NO_DIARY}`;
  const codes = new Set(diary.split(' ').filter(Boolean).map((t) => t.split('.')[0]));
  let reachedIdx = -1;
  CHAIN.forEach((alts, i) => {
    if (alts.some((c) => codes.has(c))) reachedIdx = i;
  });
  const reached = reachedIdx < 0 ? null : CHAIN[reachedIdx].find((c) => codes.has(c));
  let next = null;
  if (reached === 'doc_req' && !codes.has('doc_data')) next = 'doc_data';
  else {
    for (let i = reachedIdx + 1; i < CHAIN.length; i++) {
      const hard = CHAIN[i].find((c) => HARD.has(c));
      if (hard && !codes.has(hard)) {
        next = hard;
        break;
      }
    }
  }
  const context = [...new Set([...codes].map((c) => CONTEXT[c]).filter(Boolean))].sort().join(', ');
  return { label: `${step}: after ${reached ?? 'nothing'}${next ? `, never ${next}` : ''}`, context };
}

export function stopLines(table, samples, days) {
  if (!table.length) return [`(none in the last ${days} days)`];
  const groups = new Map();
  for (const [field, count] of table) {
    const parts = field.split('|');
    let sample = null;
    try {
      sample = JSON.parse(samples.get(field) ?? 'null');
    } catch {}
    const tool = String(sample?.tool ?? '-').replace(/^\/+|\/+$/g, '') || '-';
    const diary = typeof sample?.diary === 'string' && sample.diary.trim() ? sample.diary : null;
    const w = where(parts[3], diary);
    const label = diary == null ? w : w.label;
    const context = diary == null ? '' : w.context;
    const key = `${parts[0]} | ${tool} | ${label} | ${context || '-'}`;
    const g = groups.get(key) ?? { key, count: 0, none: diary == null };
    g.count += count;
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => a.none - b.none || b.count - a.count || (a.key < b.key ? -1 : 1));
  return ['count | area | tool | where it stopped | context', ...rows.map((g) => `${g.count} | ${g.key}`)];
}
