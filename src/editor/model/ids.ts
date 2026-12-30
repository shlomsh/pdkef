export function createElementId() {
  return crypto.randomUUID
    ? crypto.randomUUID()
    : `el-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

// Sequential `el-N` scheme predating createElementId above - still what most
// of the editor's own creation paths use (see PdfSignTool.tsx/PdfRedactTool.tsx).
// Moved here from sign.js (ARCH-01): it's pure ID bookkeeping with no
// PDF/font dependency, so a command-layer module (actionHistory.ts) importing
// it should not have to pull in sign.js's fontkit/pdf-lib export graph to get
// it. Kept alongside, not merged into, createElementId - the two schemes are
// both live and unifying them is a separate decision from where the code lives.
let nextId = 0;
export function uniqueId() { return `el-${nextId++}`; }

/** Moves the counter past every id in these records, whichever of their own fields holds it (a linked box also names its group), so work that comes back never shares one with what is made next. */
export function seedUniqueId(records: readonly (object | null)[] = []) {
  for (const record of records) {
    for (const value of Object.values(record ?? {})) {
      const match = typeof value === 'string' && /^el-(\d{1,15})$/.exec(value);
      if (match) nextId = Math.max(nextId, parseInt(match[1], 10) + 1);
    }
  }
}
