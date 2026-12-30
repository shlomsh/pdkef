// THROWAWAY (PDK-296 stage 1). Judges a saved page with pdf.js alone: no geometry or widths from strict.js.
import { readPageGlyphs } from '/src/tools/redact/lib/pageGlyphs.ts';
import { getPdfjs } from '/src/editor/adapters/pdf/pdfjsLoader.js';
import { stepOnMacrotasks } from '/src/lib/pdf/renderPage.js';
import { boxSolidity } from '/src/tools/redact/lib/check/boxSolidity.ts';

/** Draws a page without waiting for the screen, and gives the list of operations it drew: reading them again costs as much as the drawing. */
export async function draw(page, ctx, viewport, { only, ...more } = {}) {
  let list = { fnArray: [], argsArray: [] };
  const task = page.render({ canvas: null, canvasContext: ctx, viewport, operationsFilter: (i, l) => { list = l; return only ? only(i, l) : true; }, ...more }); const stop = stepOnMacrotasks(task);
  try { await task.promise; } finally { stop?.(); } return list;
}

/** Every letter the page shows, each with the number of the text operation that drew it (`op`). */
export async function lettersIn(page, all, invisibleText) {
  const { OPS } = await getPdfjs(); const list = content(all, OPS); let n = -1, there = 0;
  const args = list.argsArray.map((a, i) => { if (list.fnArray[i] !== OPS.showText) return a; n += 1; const op = String.fromCharCode(n >> 15, n & 32767); return [(a[0] ?? []).map((x) => { if (!x || typeof x !== 'object') return x; there += 1; return { unicode: op + (x.unicode ?? ''), width: x.width, isSpace: x.isSpace }; })]; });
  const out = readPageGlyphs({ fnArray: list.fnArray, argsArray: args }, OPS, (name) => { try { return page.commonObjs.get(name); } catch { return null; } }, { invisibleText });
  if (invisibleText && out.length !== there) return null; // a letter the reader passed over can't be vouched for
  for (const g of out) { g.op = (g.unicode.charCodeAt(0) << 15) + g.unicode.charCodeAt(1); g.unicode = g.unicode.slice(2); } return out;
}
/** The page's own operations, without its comments and fields: pdf.js draws those last. */
const content = (list, OPS) => { const k = list.fnArray.indexOf(OPS.beginAnnotation); return k < 0 ? list : { fnArray: list.fnArray.slice(0, k), argsArray: list.argsArray.slice(0, k) }; };
/** The letter's body as a box in page points. */
export function body(g) {
  if (g.body) return g.body; const { matrix: m, width } = g;
  const i = Math.min(0.15, 0.3 * width), z = width - i; const [a, b, c, d, e, f] = m; const ax = Math.min(a * i, a * z), Ax = Math.max(a * i, a * z), ay = Math.min(b * i, b * z), Ay = Math.max(b * i, b * z);
  return (g.body = [ax + Math.min(-0.15 * c, 0.7 * c) + e, ay + Math.min(-0.15 * d, 0.7 * d) + f, Ax + Math.max(-0.15 * c, 0.7 * c) + e, Ay + Math.max(-0.15 * d, 0.7 * d) + f]);
}
const under = (g, marks, by) => { const b = body(g); for (const m of marks) if (b[0] < m.x1 + by && b[2] > m.x0 - by && b[1] < m.y1 + by && b[3] > m.y0 - by) return true; return false; };

/**
 * Text a person can't see (under an old bar, white on white, clear, clipped away, too small). The page is drawn again
 * without its text, and every letter that will stay must make a difference in a spot no other letter reaches. Letters
 * drawn over each other are told apart by leaving out only some of them. Gives the letters that can't be seen, or a reason to
 * give up on the page.
 */
export async function hiddenText(page, glyphs, viewport, canvas, marks) {
  const { OPS } = await getPdfjs(); const W = canvas.width, H = canvas.height; const full = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data; const full32 = new Uint32Array(full.buffer);
  const spare = document.createElement('canvas'); spare.width = W; spare.height = H; const ctx = spare.getContext('2d', { willReadFrequently: true });
  const without = async (gone) => { const at = []; let n = -1; ctx.clearRect(0, 0, W, H);
    await draw(page, ctx, viewport, { only: (i, l) => { if (l.fnArray[i] !== OPS.showText) return true; at[i] ??= (n += 1); return !gone(at[i]); } }); return ctx.getImageData(0, 0, W, H).data; };
  const letters = []; const lost = []; const T = viewport.transform;
  for (const g of glyphs) {
    if (g.isSpace || !g.unicode.trim()) continue; const m = g.matrix; const w = Math.max(g.width, 0.3); const i = 0.1 * w;
    const mark = /^\p{M}+$/u.test(g.unicode); const [l, r, lo, hi] = mark ? [-0.8, w, -0.4, 1.3] : [i, w - i, -0.2, 0.85]; // a vowel or accent sits around the letter before it
    const A = T[0] * m[0] + T[2] * m[1], B = T[1] * m[0] + T[3] * m[1], C = T[0] * m[2] + T[2] * m[3], D = T[1] * m[2] + T[3] * m[3], E = T[0] * m[4] + T[2] * m[5] + T[4], F = T[1] * m[4] + T[3] * m[5] + T[5];
    const b = [Math.max(0, Math.floor(E + Math.min(A * l, A * r) + Math.min(C * lo, C * hi))), Math.max(0, Math.floor(F + Math.min(B * l, B * r) + Math.min(D * lo, D * hi))), Math.min(W, Math.ceil(E + Math.max(A * l, A * r) + Math.max(C * lo, C * hi))), Math.min(H, Math.ceil(F + Math.max(B * l, B * r) + Math.max(D * lo, D * hi)))];
    if (Math.abs(m[0] * m[3] - m[1] * m[2]) < 0.25 && !under(g, marks, 0)) { lost.push(g); continue; } // under half a point tall or wide
    if (b[2] > b[0] && b[3] > b[1]) letters.push({ g, b, stays: !under(g, marks, 0) });
  }
  // letters by place, to find the ones that share a spot
  const cell = 48; const grid = new Map(); letters.forEach((l) => { for (let y = Math.floor(l.b[1] / cell); y <= (l.b[3] - 1) / cell; y += 1) for (let x = Math.floor(l.b[0] / cell); x <= (l.b[2] - 1) / cell; x += 1) { const k = y * 4096 + x; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(l); } });
  const part = (a, b) => a === b || a.normalize('NFKD').includes(b.normalize('NFKD')) || b.normalize('NFKD').includes(a.normalize('NFKD'));
  const again = (a, b) => part(a.g.unicode, b.g.unicode) && Math.hypot(a.g.matrix[4] - b.g.matrix[4], a.g.matrix[5] - b.g.matrix[5]) < 0.08 * Math.hypot(a.g.matrix[2], a.g.matrix[3]); // drawn twice for weight, or a Thai vowel in two parts
  const near = (l) => { const s = new Set(); for (let y = Math.floor(l.b[1] / cell); y <= (l.b[3] - 1) / cell; y += 1) for (let x = Math.floor(l.b[0] / cell); x <= (l.b[2] - 1) / cell; x += 1) for (const o of grid.get(y * 4096 + x)) if (o !== l && o.g.op !== l.g.op && o.b[0] < l.b[2] && o.b[2] > l.b[0] && o.b[1] < l.b[3] && o.b[3] > l.b[1] && !again(l, o)) s.add(o); return [...s]; };
  const shows = (bare, l, others) => { const bare32 = words(bare); for (let y = l.b[1]; y < l.b[3]; y += 1) for (let x = l.b[0]; x < l.b[2]; x += 1) { const at = y * W + x; if (full32[at] === bare32[at]) continue; const i = at * 4; if ((Math.abs(full[i] - bare[i]) > 16 || Math.abs(full[i + 1] - bare[i + 1]) > 16 || Math.abs(full[i + 2] - bare[i + 2]) > 16) && !others.some((o) => x >= o.b[0] && x < o.b[2] && y >= o.b[1] && y < o.b[3])) return true; } return false; };
  const words = (d) => (d.words ??= new Uint32Array(d.buffer)); const bare = await without(() => true); const unsure = [];
  for (const l of letters) { if (!l.stays) continue; const others = near(l); if (shows(bare, l, others)) continue; if (!others.length) { window.WHY && console.log('WHY unseen', JSON.stringify([l.g.unicode, l.g.matrix, l.g.width])); lost.push(l.g); continue; } unsure.push({ l, others }); }
  // each group leaves out letters that share no spot with each other
  const groups = [];
  for (const u of unsure) { let k = groups.findIndex((s) => u.others.every((o) => !s.ops.has(o.g.op)) && s.list.every((v) => !v.others.some((o) => o.g.op === u.l.g.op))); if (k < 0) { groups.push({ ops: new Set(), list: [] }); k = groups.length - 1; } groups[k].ops.add(u.l.g.op); groups[k].list.push(u); }
  if (window.WHY && groups.length > 8) console.log('WHY groups', groups.length, unsure.length, JSON.stringify(unsure.slice(0, 5).map((u) => [u.l.g.unicode, u.l.g.op, u.others.map((o) => [o.g.unicode, o.g.op])])));
  if (groups.length > 8) return 'text drawn over text';
  for (const s of groups) { const twins = new Set(s.ops); for (const { l } of s.list) for (const o of letters) if (o !== l && again(l, o)) twins.add(o.g.op); if (s.list.some((u) => u.others.some((o) => twins.has(o.g.op)))) return 'text drawn over text';
    const some = await without((op) => twins.has(op)); for (const { l } of s.list) if (!shows(some, l, [])) { window.WHY && console.log('WHY under text', JSON.stringify([l.g.unicode, l.g.matrix])); lost.push(l.g); } }
  spare.width = 0; return lost;
}

/**
 * `why` is null when the saved page is safe to keep. `before` are the original page's letters. One drawing serves it all: the
 * canvas starts clear, and is looked at just before the small pictures, just after them, and at the end, where `solid` says
 * which boxes came out one flat colour.
 */
export async function judge(page, before, marks, patchCount, boxes) {
  const { OPS } = await getPdfjs(); const S = 2; const full = page.getViewport({ scale: S }); const W = Math.ceil(full.width); const ys = marks.flatMap((m) => [full.convertToViewportPoint(m.x0, m.y0)[1], full.convertToViewportPoint(m.x1, m.y1)[1]]); const top = Math.max(0, Math.floor(Math.min(...ys)) - 12), H = Math.max(1, Math.min(Math.ceil(full.height), Math.ceil(Math.max(...ys)) + 12) - top); const vp = page.getViewport({ scale: S, offsetY: -top });
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; const ctx = canvas.getContext('2d', { willReadFrequently: true });
  // The edge is left out: a neighbour's tail may reach in there, and only a sliver could hide in it.
  const cells = marks.map((m) => { const a = vp.convertToViewportPoint(m.x0, m.y0), b = vp.convertToViewportPoint(m.x1, m.y1); const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]); const e = Math.min(0.2 * Math.min(y1 - y0, x1 - x0), 2.4 * S); const x = Math.max(0, Math.ceil(x0 + e)), y = Math.max(0, Math.ceil(y0 + e)); return [x, y, Math.min(W, Math.floor(x1 - e)) - x, Math.min(H, Math.floor(y1 - e)) - y]; }).filter((c) => c[2] > 0 && c[3] > 0);
  const look = () => cells.map((c) => ctx.getImageData(...c).data); let bare = null, pictured = null;
  const isTag = (l, i) => (l.fnArray[i] === OPS.beginMarkedContent || l.fnArray[i] === OPS.beginMarkedContentProps) && String(l.argsArray[i]?.[0]?.name ?? l.argsArray[i]?.[0]) === 'PdkPic';
  const all = await draw(page, ctx, vp, { background: 'rgba(0,0,0,0)', only: (i, l) => { if (!bare && isTag(l, i)) bare = look(); if (!pictured && l.fnArray[i] === OPS.beginAnnotation) pictured = look(); return true; } });
  const end = look(); bare ??= end; const list = content(all, OPS); const after = await lettersIn(page, all, true).catch(() => null);
  const why = verdict(page, { before, after, marks, patchCount, list, OPS, isTag, bare, pictured, end }); let solid = null;
  if (!why) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'destination-over'; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); solid = flat(ctx, W, H, S, boxes, top, Math.ceil(full.height)); }
  canvas.width = 0; canvas.height = 0; page.cleanup(); return { why, solid };
}
const NEAR = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
/** Did every box come out one flat colour? The boxes' own part of the page is read, not all of it. */
function flat(ctx, W, h, S, boxes, top, H) {
  const y = (v) => (v / 100 * H - top) / h * 100;
  const moved = boxes.map((b) => ({ ...b, top: y(b.top), height: b.height * H / h, ...(b.stroke ? { stroke: { ...b.stroke, points: b.stroke.points.map((p) => [p[0], y(p[1])]) } } : {}) }));
  return boxSolidity({ data: ctx.getImageData(0, 0, W, h).data, width: W, height: h, scale: S }, moved).every((x) => x.solid);
}
function verdict(page, { before, after, marks, patchCount, list, OPS, isTag, bare, pictured, end }) {
  if (!before || !after) return 'page could not be read';
  // 1. letters: each one left was on the original page in that very place, none is under a mark, none is missing
  const key = (g, dx, dy) => (Math.round(g.matrix[4]) + dx) * 1e6 + Math.round(g.matrix[5]) + dy; const at = new Map();
  for (const g of before) { const k = key(g, 0, 0); const l = at.get(k); if (l) l.push(g); else at.set(k, [g]); }
  const [vx0, vy0, vx1, vy1] = page.view; const onPage = (g) => { const b = body(g); return b[0] < vx1 && b[2] > vx0 && b[1] < vy1 && b[3] > vy0; };
  let sure = 0;
  for (const g of after) {
    if (under(g, marks, -0.3)) return 'letter left under a mark';
    let ok; for (const [dx, dy] of NEAR) { if (ok) break; ok = (at.get(key(g, dx, dy)) ?? []).find((o) => o.unicode === g.unicode && Math.hypot(o.matrix[4] - g.matrix[4], o.matrix[5] - g.matrix[5]) < 0.35); }
    if (!ok) { window.WHY && console.log('WHY moved', JSON.stringify([g.unicode, g.unicode.codePointAt(0)?.toString(16), g.matrix, g.width])); return 'letter moved'; }
    if (under(ok, marks, -0.05)) return 'letter left under a mark'; // where it really was, before its line was moved to the grid
    if (!under(ok, marks, 0.05)) sure += 1;
  }
  if (sure !== before.filter((g) => onPage(g) && !under(g, marks, 0.05)).length) { window.WHY && console.log('WHY missing', sure, before.filter((g) => onPage(g) && !under(g, marks, 0.05)).length, JSON.stringify(before.filter((g) => onPage(g) && !under(g, marks, 0.05) && !after.some((o) => o.unicode === g.unicode && Math.hypot(o.matrix[4] - g.matrix[4], o.matrix[5] - g.matrix[5]) < 0.35)).slice(0, 4).map((g) => [g.unicode, g.matrix, g.width]))); return 'letters missing'; }
  // 2. ink: the page before its small pictures, on a clear background, has nothing under any mark. The pictures are tagged,
  // and are the last thing in the page: nothing else can pass as one, and no comment or field is drawn over a mark after them.
  const tags = []; list.fnArray.forEach((_, i) => { if (isTag(list, i)) tags.push(i); });
  const tail = [OPS.paintImageXObject, OPS.save, OPS.restore, OPS.transform, OPS.dependency, OPS.beginMarkedContent, OPS.beginMarkedContentProps, OPS.endMarkedContent];
  if (tags.length !== patchCount || (tags.length && list.fnArray.slice(tags[0]).some((fn) => !tail.includes(fn)))) return 'small pictures not found';
  for (const d of bare) for (let i = 3; i < d.length; i += 4) if (d[i] > 12) return 'something drawn under a mark';
  if (pictured?.some((d, k) => d.some((v, i) => Math.abs(v - end[k][i]) > 12))) return 'something drawn over a mark';
  return null;
}
