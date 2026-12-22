// SIGN-33: the style a new element starts from, as the document carries it
// (documentStyle.ts). Pure, and `defaults` is a plain argument rather than a
// set of constants imported here, so the tool keeps the one set of them.
import type { DocumentStyle } from '#editor/model/documentStyle.ts';
import type { TextAlign } from '#editor/model/editorModel.ts';

/** The carried text styling, keyed by the element-model field each one lands on. */
export interface CarriedTextStyle {
  textAlign?: TextAlign;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
}

/**
 * The text styling a document carries that an element never has on its own
 * until someone sets it (SIGN-33): alignment, bold, italic. Only the keys the
 * document actually carries come back, so an unset alignment still follows
 * the text's direction (getTextAlign) and an unset weight stays the default.
 */
export function carriedTextStyle(carried: Partial<DocumentStyle>): CarriedTextStyle {
  const style: CarriedTextStyle = {};
  if (carried.textAlign) style.textAlign = carried.textAlign;
  if (carried.bold !== undefined) style.fontWeight = carried.bold ? 'bold' : 'normal';
  if (carried.italic !== undefined) style.fontStyle = carried.italic ? 'italic' : 'normal';
  return style;
}

/**
 * SIGN-35: the style a new element in this document starts from, resolved key
 * by key through three layers: the document's own choice (`carried`), else
 * the person's latest choice in any document (`appStyle`), else `defaults`.
 * A key a document never set follows the person's latest choice; a key it
 * did set is its own, whatever is chosen elsewhere later.
 *
 * `defaults` is optional because size, direction and alignment have
 * contextual fallbacks the placement code owns: a caller that wants them left open passes no defaults and
 * gets a partial style back.
 */
export function resolveDocumentStyle(
  carried: Partial<DocumentStyle>,
  appStyle: Partial<DocumentStyle>,
  defaults: DocumentStyle,
): DocumentStyle;
export function resolveDocumentStyle(
  carried: Partial<DocumentStyle>,
  appStyle: Partial<DocumentStyle>,
  defaults?: Partial<DocumentStyle>,
): Partial<DocumentStyle>;
export function resolveDocumentStyle(
  carried: Partial<DocumentStyle>,
  appStyle: Partial<DocumentStyle>,
  defaults: Partial<DocumentStyle> = {},
): Partial<DocumentStyle> {
  const resolved: Record<string, unknown> = {};
  for (const layer of [defaults, appStyle, carried]) {
    for (const [key, value] of Object.entries(layer)) {
      if (value !== undefined) resolved[key] = value;
    }
  }
  return resolved as Partial<DocumentStyle>;
}
