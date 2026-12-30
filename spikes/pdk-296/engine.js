// THROWAWAY (PDK-296 go/no-go). Rewrites one page so nothing under a mark is left in its content.
import { PDFName, PDFDict, PDFArray, PDFRef, PDFStream, PDFNumber, decodePDFRawStream } from '@cantoo/pdf-lib';
import { tokenize, multiplyMatrix as mul, applyMatrix, transformedUnitBox } from '#editor/adapters/pdf/contentStream.js';
import { buildFontTable, decodeCodes } from '#editor/adapters/pdf/pdfFonts.js';
import { getPageContentBytes } from '#editor/adapters/pdf/pageContent.js';
import * as TS from '#editor/adapters/pdf/textState.js';

export class Fallback extends Error {}
const no = (why) => { throw new Fallback(why); };
const N = PDFName.of;
const enc = new TextEncoder();
const f = (n) => { if (Number.isInteger(n)) return String(n); const s = Math.round(n * 1e5) / 1e5; return Object.is(s, -0) ? '0' : String(s).includes('e') ? n.toFixed(5) : String(s); };
const box = (pts) => { const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }; };
const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const cut = (a, b) => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
const some = (b) => b.x1 > b.x0 && b.y1 > b.y0;
const grow = (b, d) => ({ x0: b.x0 - d, y0: b.y0 - d, x1: b.x1 + d, y1: b.y1 + d });
const mapBox = (m, b) => box([[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(([x, y]) => applyMatrix(m, x, y)));
const invert = ([a, b, c, d, e, g]) => { const k = a * d - b * c; if (!k) no('degenerate matrix'); return [d / k, -b / k, -c / k, a / k, (c * g - d * e) / k, (b * e - a * g) / k]; };
const axis = (m) => (Math.abs(m[1]) < 1e-6 && Math.abs(m[2]) < 1e-6) || (Math.abs(m[0]) < 1e-6 && Math.abs(m[3]) < 1e-6);
/** a minus each of bs, as disjoint boxes */
const minus = (a, bs) => bs.reduce((left, b) => left.flatMap((r) => {
  if (!hit(r, b)) return [r];
  const c = cut(r, b);
  return [{ ...r, y1: c.y0 }, { ...r, y0: c.y1 }, { x0: r.x0, x1: c.x0, y0: c.y0, y1: c.y1 }, { x0: c.x1, x1: r.x1, y0: c.y0, y1: c.y1 }].filter(some);
}), [a]);

export function redactPageContent(doc, page, marks, pageBox) {
  const ctx = doc.context;
  const stats = { glyphs: 0, images: 0, paths: 0, shapesCut: 0, forms: 0, annots: 0 };
  const patches = [];
  const fontInfo = new Map();
  const formNames = { n: 0 };
  const touched = (b) => marks.some((m) => hit(b, m));
  let onRemove = () => {};
  const remove = (what, b, clip) => { onRemove(); stats[what] += 1; const v = cut(cut(b, clip), pageBox); if (some(v)) patches.push(v); };

  function checkFont(resources, key) {
    const fonts = ctx.lookup(resources?.get(N('Font')));
    const dict = fonts instanceof PDFDict ? ctx.lookup(fonts.get(N(key.slice(1)))) : undefined;
    if (!(dict instanceof PDFDict)) no('font missing');
    if (fontInfo.has(dict)) return fontInfo.get(dict);
    const sub = dict.get(N('Subtype'));
    if (sub === N('Type0') && !/^\/Identity-H$/.test(String(ctx.lookup(dict.get(N('Encoding')))))) no('font character map');
    const info = { type3: sub === N('Type3') };
    fontInfo.set(dict, info);
    return info;
  }

  function run(bytes, resources, base, baseClip, depth, xobjOut) {
    // Twice when a text tag (/ActualText) is there: the first pass learns which tagged words a mark touches.
    if (!new TextDecoder('latin1').decode(bytes).includes('ActualText')) return walk(bytes, resources, base, baseClip, depth, xobjOut, null);
    const saved = { stats: { ...stats }, n: patches.length }; const seen = { tags: [] };
    walk(bytes, resources, base, baseClip, depth, new Map(), seen); Object.assign(stats, saved.stats); patches.length = saved.n;
    return walk(bytes, resources, base, baseClip, depth, xobjOut, { keep: seen.tags.map((t) => !t.hit) });
  }
  function walk(bytes, resources, base, baseClip, depth, xobjOut, tagInfo) {
    let tagN = 0; const openTags = [];
    if (depth > 12) no('forms too deep');
    const src = (a, b) => bytes.subarray(a, b);
    const fonts = buildFontTable(ctx, resources);
    const xobjects = ctx.lookup(resources?.get(N('XObject')));
    let buf = new Uint8Array(bytes.length + 1024), at = 0;
    let painted = 0, changed = false;
    let pend = [];
    let btOpen = false;
    let sent = {};            // text state the output has
    const sentStack = [];
    let penEnd = null;        // where the output's pen is
    let g = { ctm: base, clip: baseClip, lw: 1, dash: false, fp: false, sp: false, tr: 0, smask: false, ts: TS.initialTextState() };
    const stack = [];
    const outer = onRemove; onRemove = () => { outer(); for (const t of openTags) t.hit = true; };
    const put = (x) => { if (at + x.length + 1 > buf.length) { const n = new Uint8Array((at + x.length) * 2); n.set(buf); buf = n; } if (typeof x === 'string') for (let i = 0; i < x.length; i += 1) buf[at + i] = x.charCodeAt(i); else buf.set(x, at); at += x.length; buf[at] = 10; at += 1; };
    const closeText = () => { if (btOpen) { put('ET'); btOpen = false; penEnd = null; } };
    const flush = () => {
      if (pend.some((p) => p.kind !== 'state')) closeText();
      for (const p of pend) {
        if (p.kind === 'q') { put('q'); sentStack.push({ ...sent }); }
        else if (p.kind === 'cm') put(`${p.m.map(f).join(' ')} cm`);
        else put(p.bytes);
      }
      pend = [];
    };
    const state = (key, b) => { const cutAt = pend.findLastIndex((p) => p.kind === 'q'); pend = pend.filter((p, i) => i <= cutAt || !(p.kind === 'state' && (Array.isArray(key) ? key : [key]).includes(p.key))); pend.push({ kind: 'state', key: Array.isArray(key) ? key[0] : key, bytes: b }); };
    const num = (ops, i) => TS.operandNumber(ops, i);
    let ops = [], path = null, clipNext = null;
    const newPath = (t) => (path ??= { start: ops[0]?.start ?? t.start, subs: [], simple: true, pts: [], cur: null });
    const paintOp = () => { flush(); closeText(); painted += 1; };

    const showCodes = (items, original, token) => {
      const { ts } = g;
      if (!ts.fontKey || !ts.font) no('font missing');
      const info = checkFont(resources, ts.fontKey);
      if (ts.font.vertical) no('vertical text');
      if (g.tr >= 4) no('text used as a mask');
      const [cA, cB, cC, cD, cE, cF] = g.ctm; const T = ts.tm; const ux = T[0] * cA + T[1] * cC, uy = T[0] * cB + T[1] * cD, vx = T[2] * cA + T[3] * cC, vy = T[2] * cB + T[3] * cD; const y0 = -0.15 * ts.fontSize + ts.rise, y1 = 0.7 * ts.fontSize + ts.rise;
      const runs = []; let cur = null; let dropped = 0; let any = false;
      for (const item of items) {
        if (item.kern !== undefined) { g.ts = TS.advanceText(g.ts, TS.kernShift(g.ts, item.kern)); if (cur) cur.items.push(item); continue; }
        const codes = decodeCodes(item.str, ts.font); const w2 = ts.font.twoByte ? 2 : 1;
        codes.forEach((code, i) => {
          const w = TS.glyphWidth(g.ts, code);
          const tm = g.ts.tm, inset = Math.min(0.15 * ts.fontSize, 0.3 * w);
          const ox = tm[4] * cA + tm[5] * cC + cE, oy = tm[4] * cB + tm[5] * cD + cF;
          const xa = inset * ux, xb = (w - inset) * ux, ya = y0 * vx, yb = y1 * vx, xc = inset * uy, xd = (w - inset) * uy, yc = y0 * vy, yd = y1 * vy;
          const b = { x0: ox + Math.min(xa, xb) + Math.min(ya, yb), x1: ox + Math.max(xa, xb) + Math.max(ya, yb), y0: oy + Math.min(xc, xd) + Math.min(yc, yd), y1: oy + Math.max(xc, xd) + Math.max(yc, yd) };
          any = true;
          if (touched(b)) {
            if (info.type3) no('covered letter in a drawn font');
            dropped += 1; cur = null;
            const m = mul(g.ts.tm, g.ctm); const full = box([[0, -0.3 * ts.fontSize + ts.rise], [w, -0.3 * ts.fontSize + ts.rise], [0, ts.fontSize + ts.rise], [w, ts.fontSize + ts.rise]].map(([x, y]) => applyMatrix(m, x, y)));
            if (g.tr !== 3) remove('glyphs', full, g.clip); else { stats.glyphs += 1; onRemove(); }
          } else {
            if (!cur) { cur = { tm: g.ts.tm, items: [] }; runs.push(cur); }
            const piece = item.str.subarray(i * w2, i * w2 + w2); const last = cur.items.at(-1);
            if (last?.codes) { for (const c of piece) last.codes.push(c); } else cur.items.push({ codes: Array.from(piece) });
          }
          g.ts = TS.advanceText(g.ts, TS.glyphAdvance(g.ts, code));
          if (cur) cur.end = g.ts.tm;
        });
      }
      if (!any) return;
      if (dropped) changed = true;
      if (!runs.length) return;
      flush();
      if (!btOpen) { put('BT'); btOpen = true; penEnd = null; }
      const want = { Tf: `${ts.fontKey.replace(/[^!-~]|#/g, (c) => `#${c.charCodeAt(0).toString(16).padStart(2, '0')}`)} ${f(ts.fontSize)} Tf`, Tc: `${f(ts.charSpacing)} Tc`, Tw: `${f(ts.wordSpacing)} Tw`, Tz: `${f(ts.horizontalScale * 100)} Tz`, Ts: `${f(ts.rise)} Ts`, Tr: `${g.tr} Tr` };
      const zero = { Tc: '0 Tc', Tw: '0 Tw', Tz: '100 Tz', Ts: '0 Ts', Tr: '0 Tr' };
      for (const [k, v] of Object.entries(want)) if ((sent[k] ?? zero[k]) !== v) { put(v); sent[k] = v; }
      for (const r of runs) {
        const tm = r.tm.map(f).join(' ');
        if (penEnd !== tm) put(`${tm} Tm`);
        if (!dropped && original) put(original);
        else put(`[${r.items.map((i) => (i.codes ? `<${i.codes.map((c) => c.toString(16).padStart(2, '0')).join('')}>` : f(i.kern))).join('')}] TJ`);
        penEnd = r.end ? g.ts.tm.map(f).join(' ') : null;
        if (dropped) penEnd = null;
      }
      painted += 1;
    };

    const paint = (t) => {
      const op = t.value; const p = path; path = null; const clip = clipNext; clipNext = null;
      if (!p) return;
      const fill = /^(f|F|f\*|B|B\*|b|b\*)$/.test(op), stroke = /^(S|s|B|B\*|b|b\*)$/.test(op);
      const half = stroke ? (g.lw * Math.max(Math.hypot(g.ctm[0], g.ctm[1]), Math.hypot(g.ctm[2], g.ctm[3]))) / 2 : 0;
      const pathBytes = src(p.start, p.end);
      const all = p.pts.length ? grow(box(p.pts), Math.max(half, 0.01)) : null;
      if ((fill || stroke) && all) {
        if (!touched(all)) { paintOp(); put(pathBytes); put(op); }
        else {
          const simple = p.simple && axis(g.ctm) && !(fill && g.fp) && !(stroke && (g.sp || g.dash)) && !(fill && p.subs.some((s) => !s.rect));
          const inv = simple ? invert(g.ctm) : null;
          const rects = p.subs.filter((s) => s.rect).map((s) => s.rect);
          const overlap = fill && (/\*/.test(op)) && rects.some((a, i) => rects.some((b, j) => j > i && hit(a, b)));
          const segs = simple && stroke ? p.subs.flatMap((s) => s.segs) : [];
          if (!simple || overlap || segs.some(([a, b]) => Math.abs(a[0] - b[0]) > 1e-6 && Math.abs(a[1] - b[1]) > 1e-6)) { changed = true; remove('paths', all, g.clip); }
          else {
            const um = marks.map((m) => mapBox(inv, m));
            const pieces = [];
            if (fill) for (const r of rects) {
              if (!um.some((m) => hit(r, m))) { pieces.push([[r]]); continue; }
              const left = minus(r, um); if (!left.length) continue;
              const holes = um.reduce((acc, m) => [...acc, ...minus(cut(r, m), acc).filter(some)], []);
              pieces.push([[r, ...holes]]);
            }
            const lines = [];
            if (stroke) { const h = g.lw / 2; const marksGrown = um.map((m) => grow(m, h));
              for (const [a, b, joined] of segs) {
                const horiz = Math.abs(a[1] - b[1]) <= 1e-6; const k = horiz ? 0 : 1;
                let lo = Math.min(a[k], b[k]), hi = Math.max(a[k], b[k]); if (joined) { lo -= h; hi += h; }
                let left = [[lo, hi]]; const c = a[1 - k];
                for (const m of marksGrown) { const [m0, m1, c0, c1] = horiz ? [m.x0, m.x1, m.y0, m.y1] : [m.y0, m.y1, m.x0, m.x1]; if (c <= c0 || c >= c1) continue; left = left.flatMap(([l, r]) => (r <= m0 || l >= m1 ? [[l, r]] : [[l, m0], [m1, r]].filter(([x, y]) => y - x > 1e-6))); }
                for (const [l, r] of left) lines.push(horiz ? `${f(l)} ${f(c)} m ${f(r)} ${f(c)} l` : `${f(c)} ${f(l)} m ${f(c)} ${f(r)} l`);
              } }
            changed = true; stats.shapesCut += 1;
            if (pieces.length || lines.length) paintOp();
            for (const [rs] of pieces) put(`${rs.map((r) => `${f(r.x0)} ${f(r.y0)} ${f(r.x1 - r.x0)} ${f(r.y1 - r.y0)} re`).join(' ')} f*`);
            if (lines.length) { put(`q 0 J ${lines.join(' ')} S Q`); }
          }
        }
      }
      if (clip) {
        const b = p.pts.length ? box(p.pts) : { x0: 0, y0: 0, x1: 0, y1: 0 };
        if (!p.subs.every((s) => s.rect) && all && touched(all)) no('curved mask under a mark');
        g.clip = cut(g.clip, b);
        const cb = new Uint8Array(pathBytes.length + 6); cb.set(pathBytes); cb.set(enc.encode(clip === 'W*' ? '\nW* n' : '\nW n'), pathBytes.length);
        pend.push({ kind: 'clip', bytes: cb });
      }
    };

    for (const t of tokenize(bytes)) {
      if (t.type === 'inlineimage') {
        const b0 = transformedUnitBox(g.ctm); const b = { x0: b0.x, y0: b0.y, x1: b0.x + b0.width, y1: b0.y + b0.height };
        if (touched(b)) { changed = true; remove('images', b, g.clip); } else { paintOp(); put(src(t.start, t.end)); }
        ops = []; continue;
      }
      if (t.type !== 'operator') { ops.push(t); continue; }
      const op = t.value; const opBytes = src(ops[0]?.start ?? t.start, t.end);
      switch (op) {
        case 'q': stack.push(g); g = { ...g }; pend.push({ kind: 'q' }); break;
        case 'Q': { if (!stack.length) break; g = stack.pop();
          const open = pend.findLastIndex((p) => p.kind === 'q');
          if (open >= 0) pend = pend.slice(0, open); else { pend = []; closeText(); put('Q'); sent = sentStack.pop() ?? {}; }
          break; }
        case 'cm': { const m = [0, 1, 2, 3, 4, 5].map((i) => num(ops, i)); g.ctm = mul(m, g.ctm);
          const last = pend.findLast((p) => p.kind !== 'state'); if (last?.kind === 'cm') last.m = mul(m, last.m); else pend.push({ kind: 'cm', m }); break; }
        case 'w': g.lw = num(ops, 0); state('w', opBytes); break;
        case 'd': g.dash = ops[0]?.type === 'array' && ops[0].value.length > 0; state('d', opBytes); break;
        case 'J': case 'j': case 'M': case 'ri': case 'i': state(op, opBytes); break;
        case 'gs': { const d = ctx.lookup(ctx.lookup(resources?.get(N('ExtGState')))?.get(N(ops[0]?.value)));
          if (d instanceof PDFDict) { if (d.has(N('Font'))) no('font set by graphics state'); const s = ctx.lookup(d.get(N('SMask'))); if (s instanceof PDFDict) { g.smask = true; stats.smask = 1; no('soft mask'); } const lw = ctx.lookup(d.get(N('LW'))); if (lw instanceof PDFNumber) g.lw = lw.asNumber(); if (d.has(N('D'))) g.dash = true; }
          pend.push({ kind: 'state', key: `gs${ops[0]?.value}`, bytes: opBytes }); break; }
        case 'g': case 'rg': case 'k': case 'cs': g.fp = false; state(['fill', 'filln'], opBytes); break;
        case 'G': case 'RG': case 'K': case 'CS': g.sp = false; state(['str', 'strn'], opBytes); break;
        case 'sc': case 'scn': g.fp = ops.at(-1)?.type === 'name'; state('filln', opBytes); break;
        case 'SC': case 'SCN': g.sp = ops.at(-1)?.type === 'name'; state('strn', opBytes); break;
        case 'm': case 'l': { const p = newPath(t); const u = [num(ops, 0), num(ops, 1)]; const pt = applyMatrix(g.ctm, ...u); p.pts.push(pt); p.end = t.end;
          if (op === 'm' || !p.cur) { p.cur = { poly: [u], segs: [] }; p.subs.push(p.cur); } else { p.cur.segs.push([p.cur.poly.at(-1), u, p.cur.poly.length > 1]); p.cur.poly.push(u); } break; }
        case 'c': case 'v': case 'y': { const p = newPath(t); p.simple = false; p.end = t.end; for (let i = 0; i + 1 < ops.length; i += 2) p.pts.push(applyMatrix(g.ctm, num(ops, i), num(ops, i + 1))); p.cur ??= { poly: [], segs: [] }; p.cur.poly.push([num(ops, ops.length - 2), num(ops, ops.length - 1)]); break; }
        case 'h': if (path?.cur) { const s = path.cur; path.end = t.end; if (s.poly.length > 2) s.segs.push([s.poly.at(-1), s.poly[0], true]); s.closed = true; } break;
        case 're': { const p = newPath(t); p.end = t.end; const [x, y, w, h] = [0, 1, 2, 3].map((i) => num(ops, i)); const c = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; c.forEach((q) => p.pts.push(applyMatrix(g.ctm, ...q)));
          p.subs.push({ rect: box(c), segs: c.map((a, i) => [a, c[(i + 1) % 4], true]), poly: c }); p.cur = null; break; }
        case 'W': case 'W*': clipNext = op; break;
        case 'f': case 'F': case 'f*': case 'B': case 'B*': case 'b': case 'b*': case 'S': case 's': case 'n':
          if (path) for (const s of path.subs) if (!s.rect && (s.poly.length === 4 || (s.poly.length === 5 && String(s.poly[0]) === String(s.poly[4])))) { const b = box(s.poly); if (s.poly.slice(0, 4).every(([x, y], i, a) => (x === b.x0 || x === b.x1) && (y === b.y0 || y === b.y1) && ((x === a[(i + 1) % 4][0]) !== (y === a[(i + 1) % 4][1])))) s.rect = b; }
          paint(t); break;
        case 'sh': if (touched(g.clip)) { changed = true; remove('paths', g.clip, g.clip); } else { paintOp(); put(opBytes); } break;
        case 'Do': {
          const name = ops.at(-1)?.value; const ref = xobjects instanceof PDFDict ? xobjects.get(N(name)) : undefined; const x = ctx.lookup(ref);
          if (!(x instanceof PDFStream)) break;
          if (x.dict.get(N('Subtype')) === N('Image')) {
            const b0 = transformedUnitBox(g.ctm); const b = { x0: b0.x, y0: b0.y, x1: b0.x + b0.width, y1: b0.y + b0.height };
            if (touched(b)) { changed = true; remove('images', b, g.clip); } else { paintOp(); put(opBytes); }
          } else {
            const mtx = ctx.lookup(x.dict.get(N('Matrix'))); const m = mtx instanceof PDFArray ? mtx.asArray().map((v) => ctx.lookup(v).asNumber()) : [1, 0, 0, 1, 0, 0];
            const inner = mul(m, g.ctm); const bb = ctx.lookup(x.dict.get(N('BBox'))); const r = bb instanceof PDFArray ? bb.asArray().map((v) => ctx.lookup(v).asNumber()) : null;
            const clip = r ? cut(g.clip, mapBox(inner, { x0: Math.min(r[0], r[2]), y0: Math.min(r[1], r[3]), x1: Math.max(r[0], r[2]), y1: Math.max(r[1], r[3]) })) : g.clip;
            const own = ctx.lookup(x.dict.get(N('Resources'))); const res = own instanceof PDFDict ? own : resources;
            const xo = new Map();
            const sub = run(decodePDFRawStream(x).decode(), res, inner, clip, depth + 1, xo);
            if (!sub.changed) { paintOp(); put(opBytes); }
            else { changed = true; stats.forms += 1; if (sub.painted) {
              const dict = {}; for (const [k, v] of x.dict.entries()) if (!/^\/(Filter|DecodeParms|Length|Resources|PieceInfo|Metadata|LastModified|StructParents?)$/.test(k.asString())) dict[k.asString().slice(1)] = v;
              const s = ctx.flateStream(sub.bytes, dict); s.dict.set(N('Resources'), withForms(res, xo));
              const nm = `Pdk${formNames.n += 1}`; xobjOut.set(nm, ctx.register(s)); paintOp(); put(`/${nm} Do`); } }
          }
          break; }
        case 'BT': g.ts = TS.beginText(g.ts); break;
        case 'ET': break;
        case 'Tr': g.tr = num(ops, 0); break;
        case 'Tj': case "'": case '"': { if (op === '"') g.ts = TS.setQuoteSpacing(g.ts, ops); if (op !== 'Tj') g.ts = TS.moveToNextLine(g.ts); const s = ops.at(-1); if (s?.type === 'string' || s?.type === 'hexstring') showCodes([{ str: s.value }], op === 'Tj' ? opBytes : null, t); break; }
        case 'TJ': { const a = ops.at(-1); if (a?.type === 'array') showCodes(a.value.filter((v) => /number|string/.test(v.type)).map((v) => (v.type === 'number' ? { kern: v.value } : { str: v.value })), opBytes, t); break; }
        case 'Tf': case 'Tc': case 'Tw': case 'Tz': case 'TL': case 'Ts': case 'Tm': case 'Td': case 'TD': case 'T*': g.ts = TS.applyTextStateOperator(g.ts, op, ops, fonts); break;
        case 'BMC': case 'BDC': { const oc = ops[0]?.value === 'OC'; stack.mc = [...(stack.mc ?? []), oc]; if (oc) { paintOp(); put(opBytes); }
          const tag = { hit: false, on: false }; if (tagInfo?.tags) tagInfo.tags.push(tag); else if (tagInfo?.keep[tagN] && !oc && ops.at(-1)?.type === 'dict' && ops.at(-1).value.some((v) => v.value === 'ActualText')) { tag.on = true; flush(); closeText(); put(opBytes); }
          tagN += 1; openTags.push(tag); break; }
        case 'EMC': { const oc = stack.mc?.pop(); if (openTags.pop()?.on) { closeText(); put('EMC'); } if (oc) { flush(); closeText(); put('EMC'); } break; }
        case 'MP': case 'DP': case 'BX': case 'EX': break;
        default: no(`unknown operator ${op.slice(0, 12)}`);
      }
      ops = [];
    }
    closeText(); while (sentStack.length) { put('Q'); sentStack.pop(); }
    const res = buf.slice(0, at); onRemove = outer;
    return { bytes: res, changed, painted };
  }

  const withForms = (res, xo) => {
    const d = PDFDict.withContext(ctx); for (const [k, v] of res?.entries() ?? []) d.set(k, v);
    if (xo.size) { const x = PDFDict.withContext(ctx); const old = ctx.lookup(res?.get(N('XObject'))); if (old instanceof PDFDict) for (const [k, v] of old.entries()) x.set(k, v); for (const [k, v] of xo) x.set(N(k), v); d.set(N('XObject'), x); }
    return d;
  };

  const resources = page.node.Resources(); const xo = new Map();
  const result = run(getPageContentBytes(page), resources, [1, 0, 0, 1, 0, 0], pageBox, 0, xo);

  // comments and fields under a mark
  const annots = ctx.lookup(page.node.get(N('Annots')));
  const doomed = [];
  if (annots instanceof PDFArray) {
    const kept = annots.asArray().filter((ref) => {
      const a = ctx.lookup(ref); if (!(a instanceof PDFDict)) return false;
      const r = ctx.lookup(a.get(N('Rect'))); if (!(r instanceof PDFArray)) return true;
      const [x0, y0, x1, y1] = r.asArray().map((v) => ctx.lookup(v).asNumber()); const b = { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) };
      if (!touched(b)) return true;
      stats.annots += 1; if (a.get(N('Subtype')) !== N('Link')) { const v = cut(b, pageBox); if (some(v)) patches.push(v); }
      doomed.push(ref); return false;
    });
    if (doomed.length) page.node.set(N('Annots'), ctx.obj(kept));
  }
  const area = (b) => (b.x1 - b.x0) * (b.y1 - b.y0);
  const all = [...marks.map((m) => cut(m, pageBox)).filter(some), ...patches];
  for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) {
    const u = { x0: Math.min(all[i].x0, all[j].x0), y0: Math.min(all[i].y0, all[j].y0), x1: Math.max(all[i].x1, all[j].x1), y1: Math.max(all[i].y1, all[j].y1) };
    if (area(u) <= 1.25 * (area(all[i]) + area(all[j])) && hit(all[i], all[j])) { all[i] = u; all.splice(j, 1); i = -1; break; }
  }
  const share = all.reduce((n, b) => n + area(b), 0) / area(pageBox);
  if (share > 0.5) no('picture would cover most of the page');
  return { commit() {
    if (result.changed) { page.node.set(N('Contents'), ctx.register(ctx.flateStream(result.bytes))); page.node.set(N('Resources'), withForms(resources, xo)); }
    else { page.node.set(N('Contents'), ctx.register(ctx.flateStream(result.bytes))); }
    for (const ref of doomed) if (ref instanceof PDFRef) ctx.delete(ref);
    for (const k of ['StructParents', 'PieceInfo', 'Metadata', 'Thumb', 'B']) page.node.delete(N(k));
  }, patches: all, share, stats };
}
