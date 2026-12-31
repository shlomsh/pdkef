/**
 * Where all the time of one save went, in exact milliseconds, so a slow or failed save can be traced on its own (PDK-249).
 * Every level says what its parts leave over as `other`, so nothing goes unnamed. It holds times and what the slowest page asked
 * of the computer, and nothing a document says: no page number, place, word or name.
 */
import type { DrawnPagePart, SaveTimings } from './exportTrace.ts';

/** Cut to whole milliseconds, never rounded up, so parts cannot add up to more than their level. */
const whole = (ms: number | undefined) => (ms === undefined ? undefined : Math.floor(ms));
const sum = (parts: (number | undefined)[]) => parts.reduce<number>((all, ms) => all + (whole(ms) ?? 0), 0);
const less = (level: number, parts: (number | undefined)[]) => Math.max(0, Math.floor(level) - sum(parts));

const drawParts = (total: number, { render, pixels, blur, pause, encode }: Partial<Record<DrawnPagePart, number>>) => ({
  total: whole(total), render: whole(render), pixels: whole(pixels), blur: whole(blur), pause: whole(pause), encode: whole(encode),
  other: less(total, [render, pixels, blur, pause, encode]),
});

const IMAGE_BANDS: [upTo: number, band: string][] = [[0, 'none'], [1, 'under_1mp'], [4, '1_4mp'], [16, '4_16mp']];
const imagesBand = (mp: number) => IMAGE_BANDS.find(([upTo]) => mp <= upTo)?.[1] ?? 'over_16mp';
const shareBand = (share: number) => (share === 0 ? 'none' : share < 0.5 ? 'some' : 'most');

const onePage = ({ ms, parts, blurs, canvasMp, imagesMp }: SaveTimings['drawn'][number]) =>
  ({ ...drawParts(ms, parts), blurs, canvas_mp: canvasMp, images: imagesBand(imagesMp) });

/** The drawing of the first page (which also starts pdf.js up), the middle one and the slowest. */
function pageTimes(drawn: SaveTimings['drawn']) {
  if (drawn.length === 0) return undefined;
  const bySpeed = [...drawn].sort((a, b) => a.ms - b.ms);
  return {
    first: whole(drawn[0].ms),
    middle: whole(bySpeed[Math.floor((drawn.length - 1) / 2)].ms),
    slowest: onePage(bySpeed.at(-1)!),
    with_images: shareBand(drawn.filter(({ imagesMp }) => imagesMp > 1).length / drawn.length),
  };
}

export function saveBreakdown(save: SaveTimings, checkMs: number) {
  const { ms, phases } = save;
  const { import: load, parse, pdfjs_open: reader, pages: draw, delete: deleting, assemble, save: saving } = phases;
  return {
    total: sum([load, parse, reader, draw, deleting, assemble, saving, checkMs]),
    load: whole(load),
    open: { parse: whole(parse), reader: whole(reader) },
    draw: draw === undefined ? undefined : drawParts(draw, ms),
    write: { delete: whole(deleting), assemble: whole(assemble), save: whole(saving) },
    check: {
      total: whole(checkMs),
      original: whole(ms.check_original),
      open: whole(ms.check_open),
      read: ms.check_saved === undefined ? undefined : less(ms.check_saved, [ms.check_open, ms.check_boxes]),
      boxes: whole(ms.check_boxes),
      details: whole(ms.check_details),
      match: ms.check_match === undefined ? undefined : less(ms.check_match, [ms.check_details]),
      sight: whole(ms.check_sight),
      other: less(checkMs, [ms.check_original, ms.check_saved ?? ms.check_open, ms.check_match, ms.check_sight]),
    },
    pages: pageTimes(save.drawn),
    unfinished_page: save.unfinished && onePage(save.unfinished),
  };
}
