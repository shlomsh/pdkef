import type { ToolCopy } from '#editor-ui/EditorToolStatus.tsx';
import type { SignToolType } from '#editor/model/editorModel.ts';
import type { SignMessages } from '#editor/registry/messages.ts';

// Every tool-facing string, built from `t` per render (LOC-09 stage 1) so a
// Hebrew catalogue reaches it the same way the English default does.
export const buildToolCopy = (t: SignMessages): Record<SignToolType, ToolCopy> => ({
  text:      { action: t.textAction,      actionTouch: t.textActionTouch,      button: t.textButton },
  date:      { action: t.dateAction,      actionTouch: t.dateActionTouch,      button: t.dateButton },
  symbol:    { action: t.markAction,    actionTouch: t.markActionTouch,    button: t.markButton },
  signature: { action: t.signatureAction, actionTouch: t.signatureActionTouch, button: t.signButton },
  whiteout:  { action: t.whiteoutAction,  actionTouch: t.whiteoutActionTouch,  button: t.whiteoutButton },
  ellipse:   { action: t.ellipseAction,   actionTouch: t.ellipseActionTouch,   button: t.ellipseLabel },
  rectangle: { action: t.rectangleAction, actionTouch: t.rectangleActionTouch, button: t.rectangleLabel },
  line:      { action: t.lineAction,      actionTouch: t.lineActionTouch,      button: t.lineLabel },
  highlight: { action: t.highlightAction, actionTouch: t.highlightActionTouch, button: t.highlightLabel },
  comment:   { action: t.commentAction,   actionTouch: t.commentActionTouch,   button: t.commentToolLabel },
});

/**
 * The tip line: `copy` for the armed tool, null when none is (or it has no copy), and `idle` at rest.
 * How to re-edit a text box is only worth saying once one exists. `fields` is the form's detected fields
 * when the keys can fill them (fill mode with a mouse, so most likely a keyboard too), which nothing else
 * on screen gives away (PDK-122).
 */
export function toolbarTips({ t, armed, hasTextElement, fields }: {
  t: SignMessages;
  armed: SignToolType | null;
  hasTextElement: boolean;
  fields: { hasFields: boolean; hasTickBoxes: boolean } | null;
}): { copy: ToolCopy | null; idle: string } {
  const keys = fields?.hasFields ? [t.tipNextField, ...(fields.hasTickBoxes ? [t.tipTickBox] : [])] : [];
  const copy = armed ? buildToolCopy(t)[armed] ?? null : null;
  const rest = keys.length > 0 ? keys : hasTextElement ? [t.tipEditText] : [];
  return {
    copy: copy && armed === 'text' ? { ...copy, action: [copy.action, ...keys].join(' ') } : copy,
    idle: [t.tipIdle, ...rest].join(' '),
  };
}
