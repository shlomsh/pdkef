import { resolveFontSubstitution } from '#editor/text/fonts.js';
import type { TextElement } from '#editor/model/editorModel.ts';

/**
 * What typing `text` into a text box changes, for a placed box and a fill mode field alike.
 *
 * A new text box starts with the app's neutral default, not a meaningful typographic decision.
 * Let its first real content select a family that can be represented, so typing Hebrew (or another
 * supported script) is uninterrupted. A family selected through the menu is deliberately
 * different: retain it and let the existing support notice explain any automatic rendering
 * fallback.
 */
export function typedTextPatch(element: TextElement, text: string): { text: string; fontFamily?: string } {
  if (element.fontFamilyExplicit !== false) return { text };
  const { family } = resolveFontSubstitution(element.fontFamily, text, element.fontWeight || 'normal', element.fontStyle || 'normal');
  return family === element.fontFamily ? { text } : { text, fontFamily: family };
}
