interface Mark { x: number; y: number; w: number; h: number }

/** A cover up to this tall, in points, hides one line. A taller one gets lines about LINE_PT apart. */
const [ONE_LINE_PT, LINE_PT] = [28, 18];

/** Numbers from 0 to 1 that are the same for the same id, so the screen and the saved file draw the same marks. */
function numbersFrom(id: string): () => number {
  let state = 2166136261;
  for (const letter of id) state = Math.imul(state ^ letter.codePointAt(0)!, 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The strokes a blur cover blurs in place of the words it hides (madeUpBlur.ts): lines of short upright bars in groups
 * as long as words. They are no letters, so a light blur never shows a word or a number that was not there. They come from
 * the cover's id and size alone. All in points, from the cover's top left corner.
 */
export function madeUpMarks(id: string, width: number, height: number, lineHeight: number): Mark[] {
  const next = numbersFrom(id);
  const pitch = lineHeight <= ONE_LINE_PT ? lineHeight : lineHeight / Math.round(lineHeight / LINE_PT);
  const lines = Math.max(1, Math.round(height / pitch));
  const marks: Mark[] = [];
  for (let line = 0; line < lines; line += 1) {
    // Several lines end unevenly, as a paragraph's do.
    const end = (width - 0.2 * pitch) * (lines === 1 ? 1 : 0.45 + 0.55 * next());
    const bottom = (line + 0.72) * (height / lines);
    let x = 0.2 * pitch;
    while (x < end) {
      const letters = 3 + Math.floor(next() * 7);
      for (let bar = 0; bar < letters * 2 && x < end; bar += 1) {
        const tall = (next() < 0.25 ? 0.52 : 0.36) * pitch;
        const wide = (0.05 + 0.05 * next()) * pitch;
        marks.push({ x, y: bottom - tall, w: Math.min(wide, end - x), h: tall });
        // A short bar across, at the top or the foot, as letters have.
        const step = (0.15 + 0.08 * next()) * pitch;
        if (next() < 0.5) marks.push({ x, y: next() < 0.5 ? bottom - 0.36 * pitch : bottom - 0.06 * pitch, w: Math.min(step, end - x), h: 0.06 * pitch });
        x += step;
      }
      x += 0.3 * pitch;
    }
  }
  return marks;
}
