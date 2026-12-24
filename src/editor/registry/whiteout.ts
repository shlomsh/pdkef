import type { ElementDefinition } from './types.ts';
import type { WhiteoutElement } from '../model/editorModel.ts';
import { rgb } from '#lib/pdf/pdfLiterals.ts';
import { hasBoxGeometry, hasNumber, hasRoundEndsOrNone, hasString, isRecord } from './schema.ts';
import { applyBoxResize } from './boxResize.ts';
import { hexToRgbFractions } from '../text/imageTint.js';
import { percentToPoints } from '../geometry/coords.js';
export const whiteoutDefinition: ElementDefinition<WhiteoutElement> = {
  type: 'whiteout',
  schema: (value): value is WhiteoutElement => isRecord(value) && value.type === 'whiteout' && hasString(value, 'id')
    && hasNumber(value, 'pageIndex') && hasBoxGeometry(value) && hasRoundEndsOrNone(value),
  creation: { mode: 'drag', create: ({ id, pageIndex, point, whiteoutColor }) => ({ id, type: 'whiteout', pageIndex, left: point.left, top: point.top, width: 0, height: 0, color: whiteoutColor }) },
  serialize: (element, context) => {
    const { width, height, color } = element;
    if (context.redaction) {
      return { kind: 'solid' as const, element: { ...element, color: color || '#000000' } };
    }
    const { page, pdfWidth, pdfHeight, pdfX, pdfY } = context;
    const heightPoints = percentToPoints(height, pdfHeight);
    const { r, g, b } = hexToRgbFractions(color, '#ffffff');
    page.drawRectangle({ x: pdfX, y: pdfY - heightPoints, width: percentToPoints(width, pdfWidth), height: heightPoints, color: rgb(r, g, b) });
  },
  view: { isShape: true },
  resizeBehavior: { handles: ['top', 'right', 'bottom', 'left', 'top-left', 'top-right', 'bottom-left', 'bottom-right'], applyBoxResize },
};
