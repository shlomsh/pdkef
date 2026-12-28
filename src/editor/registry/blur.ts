import type { ElementDefinition } from './types.ts';
import type { BlurElement } from '../model/editorModel.ts';
import { isBlurStrengthValue } from '../model/blurStrength.ts';
import { hasBoxGeometry, hasNumber, hasRoundEndsOrNone, hasString, isRecord } from './schema.ts';
import { applyBoxResize } from './boxResize.ts';

export const blurDefinition: ElementDefinition<BlurElement> = {
  type: 'blur',
  schema: (value): value is BlurElement => isRecord(value) && value.type === 'blur' && hasString(value, 'id') && hasNumber(value, 'pageIndex') && hasBoxGeometry(value) && (value.strength === undefined || isBlurStrengthValue(value.strength)) && (value.blurBasis === undefined || value.blurBasis === null || value.blurBasis === 'unread' || (hasNumber(value, 'blurBasis') && Number(value.blurBasis) > 0)) && hasRoundEndsOrNone(value),
  creation: { mode: 'drag', create: ({ id, pageIndex, point }) => ({ id, type: 'blur', pageIndex, left: point.left, top: point.top, width: 0, height: 0 }) },
  serialize: (element) => ({
    kind: 'blur',
    element,
  }),
  resizeBehavior: { handles: ['top', 'right', 'bottom', 'left', 'top-left', 'top-right', 'bottom-left', 'bottom-right'], applyBoxResize },
};
