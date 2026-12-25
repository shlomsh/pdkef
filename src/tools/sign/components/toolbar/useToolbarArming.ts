import { useSignTool } from '../SignToolContext.tsx';
import { isMoreTool } from '../MoreToolsMenu.tsx';
import { isShapeTool, type ShapeTool } from '../toolButtonProps.ts';
import type { buildToolCopy } from '../toolCopy.ts';
import { useArmTool, useAutoArmHint } from '#editor-ui/hooks/toolArming.js';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import type { SignToolType } from '#editor/model/editorModel.ts';

// Every SignToolType TOOL_COPY (toolCopy.ts) has an entry for - a static list rather
// than deriving it from TOOL_COPY's own keys, since TOOL_COPY is now built
// per-render from the message catalogue (LOC-09 stage 1) and this guard has to
// exist before that render happens.
const SIGN_TOOL_TYPES: readonly SignToolType[] = ['text', 'date', 'symbol', 'signature', 'whiteout', 'ellipse', 'rectangle', 'line', 'highlight', 'comment'];
const isSignToolType = (tool: string): tool is SignToolType => (SIGN_TOOL_TYPES as readonly string[]).includes(tool);

/** Every way Sign's toolbar arms, locks and unlocks a tool: each dispatches,
 * announces, and notes the arm for the touch hint and the action trail. */
export function useToolbarArming({ t, toolCopy, setAnnouncement }: {
  t: SignMessages;
  toolCopy: ReturnType<typeof buildToolCopy>;
  setAnnouncement: (msg: string) => void;
}) {
  const { state, dispatch } = useSignTool();
  const selectedTool = state.selectedTool;
  const toolLocked = state.toolLocked;

  const setSelectedTool = (tool: SignToolType | null) => {
    dispatch({ type: 'SET_TOOL', payload: tool });
  };

  const lockTool = (tool: SignToolType) => {
    dispatch({ type: 'SET_TOOL', payload: { tool, locked: true } });
    setAnnouncement(formatMessage(t.toolLocked, { button: toolCopy[tool].button }));
  };

  // One-shot arming, double-click to lock. The gesture itself lives in
  // editor-ui/hooks/toolArming.js so this toolbar and Redact's cannot drift on it.
  const { autoShowTool, noteArmed } = useAutoArmHint();
  const armTool = useArmTool({
    selectedTool,
    arm: (next: string | null) => {
      if (next !== null && !isSignToolType(next)) return;
      setSelectedTool(next);
      if (next) {
        setAnnouncement(formatMessage(t.toolActive, { button: toolCopy[next].button, action: toolCopy[next].action }));
        // One hint for the More button, whichever of its tools was armed.
        noteArmed(isMoreTool(next) ? 'more' : next);
        recordAction('arm_tool');
      }
    },
    lock: (tool: string) => {
      if (isSignToolType(tool)) lockTool(tool);
    },
  });

  // The switch's other half, and deliberately not "disarm": a bare SET_TOOL
  // payload arms without locking, so switching off lands back in exactly the
  // state switching on was entered from. Dropping the tool here instead is what
  // made the old chip a one-way door - see EditorToolStatus.tsx.
  const unlockTool = (tool: SignToolType) => {
    dispatch({ type: 'SET_TOOL', payload: tool });
    setAnnouncement(formatMessage(t.toolUnlocked, { button: toolCopy[tool].button }));
  };

  const chooseShape = (tool: ShapeTool) => {
    // The lock carries only across shapes: picking another shape re-arms the
    // same family, but another tool's lock (Text, say) must not leak onto the
    // shape picked - SIGN-30. A bare SET_TOOL always clears `toolLocked`.
    dispatch({ type: 'SET_TOOL', payload: { tool, locked: toolLocked && isShapeTool(selectedTool) } });
    setAnnouncement(formatMessage(t.toolActive, { button: toolCopy[tool].button, action: toolCopy[tool].action }));
    noteArmed('more');
    recordAction('arm_tool');
  };

  /** The re-arm half of picking a saved signature from Sign's menu. */
  const rearmSignature = () => {
    // Preserve the lock only if Sign itself was already the locked tool: this
    // re-arms `signature` from a menu rather than switching tools, so a
    // locked Sign that was double-clicked before picking a different saved
    // signature must stay locked. But if some OTHER tool was locked (Text,
    // say) when this menu happened to be opened, `toolLocked` describes THAT
    // tool, not this one - carrying it over would lock Sign nobody asked to
    // lock. A bare SET_TOOL always clears `toolLocked` (SignToolContext.tsx),
    // which is right for switching tools but wrong for a same-family re-arm -
    // see SIGN-30.
    dispatch({ type: 'SET_TOOL', payload: { tool: 'signature', locked: toolLocked && selectedTool === 'signature' } });
    setAnnouncement(formatMessage(t.signToolActive, { action: toolCopy.signature.action }));
    noteArmed('signature');
    recordAction('arm_tool');
  };

  return { autoShowTool, armTool, lockTool, unlockTool, chooseShape, rearmSignature };
}
