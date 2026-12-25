import { useState, useEffect, useRef } from 'preact/hooks';
import { useSavedSignatures } from '../SavedSignaturesContext.tsx';
import { toolButtonProps } from '../toolButtonProps.ts';
import Popover from '#shell/Popover.tsx';
import ArmHint from '#editor-ui/ArmHint.tsx';
import { useDoubleTap } from '#editor-ui/hooks/toolArming.js';
import type { SignMessages } from '#editor/registry/messages.ts';
import type { SavedSignature } from '#editor/model/savedSignature.ts';
import type { SignToolType } from '#editor/model/editorModel.ts';
import styles from '#editor-ui/SignToolbar.module.css';
import controlStyles from '#editor-ui/EditorControls.module.css';

type SavedSignatures = ReturnType<typeof useSavedSignatures>;

/** What the Sign button's popover holds: the saved signatures, then New. */
function SavedSignaturesMenu({ t, savedSignatures, onPick, onDelete, onNew, onMouseEnter, onMouseLeave }: {
  t: SignMessages;
  savedSignatures: SavedSignatures['savedSignatures'];
  onPick: (sig: SavedSignature) => void;
  onDelete: SavedSignatures['onDeleteSavedSignature'];
  onNew: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}) {
  return (
    <div
      className={`${controlStyles.popover} ${controlStyles['signature-menu']}`}
      data-editor-signature-popover
      role="menu"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className={`${controlStyles['dropdown-list']} ${controlStyles.clean}`}>
        {savedSignatures.map((sig) => (
          <div
            key={sig.id}
            className={controlStyles['dropdown-item']}
            data-editor-signature-item
            role="menuitem"
            onClick={() => onPick(sig)}
          >
            <img src={sig.dataUrl} alt={t.savedSignatureAlt} />
            <button
              type="button"
              className={controlStyles['dropdown-item-delete']}
              data-editor-signature-delete
              onClick={(e) => {
                e.stopPropagation();
                onDelete(sig.id, e);
              }}
              title={t.deleteSignatureLabel}
              aria-label={t.deleteSignatureLabel}
            >
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        className={controlStyles['dropdown-add-button']}
        onClick={onNew}
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
        <span className={styles.label}>{t.newSignatureButton}</span>
      </button>
    </div>
  );
}

/** The Sign button: its ArmHint, the saved signatures menu, and the ways to lock it. */
export default function SignatureToolButton({ t, action, selectedTool, toolLocked, isCoarsePointer, autoShowTool, setDialogOpen, lockTool, rearmSignature }: {
  t: SignMessages;
  /** The signature tool's sentence from TOOL_COPY. */
  action: string;
  selectedTool: SignToolType | null;
  toolLocked: boolean;
  isCoarsePointer: boolean;
  autoShowTool: string | null;
  setDialogOpen: (open: boolean) => void;
  lockTool: (tool: SignToolType) => void;
  rearmSignature: () => void;
}) {
  const { savedSignatures, activeSignature, setActiveSignature, onDeleteSavedSignature } = useSavedSignatures();
  const [showSigDropdown, setShowSigDropdown] = useState(false);
  const sigCloseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const openSig = () => {
    clearTimeout(sigCloseTimer.current);
    if (savedSignatures.length > 0) {
      setShowSigDropdown(true);
    }
  };
  const scheduleCloseSig = () => {
    clearTimeout(sigCloseTimer.current);
    sigCloseTimer.current = setTimeout(() => setShowSigDropdown(false), 180);
  };

  useEffect(() => {
    return () => {
      clearTimeout(sigCloseTimer.current);
    };
  }, []);

  const handleSignatureBtnClick = (e: MouseEvent) => {
    if (savedSignatures.length === 0) {
      setDialogOpen(true);
      return;
    }
    if (isDoubleTap('signature', e, showSigDropdown)) lockSignature();
  };

  const handleSelectSavedSignature = (sig: SavedSignature) => {
    setActiveSignature(sig);
    rearmSignature();
    setShowSigDropdown(false);
  };

  // Sign is a dropdown-trigger button, so a
  // real dblclick handler on the wrapping div is what has to lock it - counting
  // e.detail on the button itself would be fighting floating-ui's own click
  // handler, which toggles the popover on every click including both of a
  // double-click. Locking only makes sense once a signature exists to place;
  // activeSignature outlives a one-shot placement's disarm, so double-clicking
  // right after placing one still re-arms and locks it, same as More's last pick
  // does.
  const lockSignature = () => {
    if (!activeSignature) return;
    lockTool('signature');
    setShowSigDropdown(false);
  };

  // A phone sends no dependable dblclick, so on touch Sign locks on two quick taps instead (SIGN-31, toolArming.js's useDoubleTap),
  // and only while the menu the first tap opened is still open: a pick from
  // the menu closes it, so "tap, pick, tap to reopen" can never lock.
  // Sign's menu opens by tap alone there: the hover opener below would fire on
  // the same tap as the click that toggles the menu, opening and shutting it
  // at once, so the first tap looked like it did nothing.
  const isDoubleTap = useDoubleTap();
  const hoverMenu = <T,>(handler: T) => (isCoarsePointer ? undefined : handler);

  // ArmHint anchors to
  // the dropdown div, not the button Popover clones. `locked` doubles
  // as "nothing to teach yet" here - before a signature exists, this
  // button's click opens the create dialog rather than arming
  // anything, and ArmHint's own `locked` branch already means "render
  // the trigger plain, no hover wiring" for exactly that case, so
  // there is no need for a second conditional path.
  return (
    <ArmHint
      tool="signature"
      label={t.signButton}
      action={action}
      locked={!activeSignature || (selectedTool === 'signature' && toolLocked)}
      autoShowTool={autoShowTool}
      hintTemplate={t.armHint} touchHintTemplate={t.armHintTouch}
    >
      <div
        className={styles.dropdown}
        onMouseEnter={hoverMenu(openSig)}
        onMouseLeave={hoverMenu(scheduleCloseSig)}
        onDblClick={lockSignature}
      >
        <Popover
          open={showSigDropdown}
          onOpenChange={setShowSigDropdown}
          placement="bottom-start"
          trigger={
            <button
              type="button"
              {...toolButtonProps(selectedTool === 'signature', toolLocked)}
              onClick={handleSignatureBtnClick}
              // Only said here when there is nothing yet for ArmHint to
              // teach: once a signature exists, ArmHint's own bubble
              // (wrapping the div above) covers this button instead, and
              // showing both would duplicate the description.
              title={activeSignature ? undefined : t.selectSignatureTitle}
              aria-pressed={selectedTool === 'signature'}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 15c2 0 2.5-9 4.5-9s1 11 3 11 2.5-9 4.5-9 1.5 7 3 7c1 0 1.7-1 2.5-2" />
                <path d="M3 21h18" />
              </svg>
              <span className={styles.label}>{t.signButton}</span>
            </button>
          }
          content={
            <SavedSignaturesMenu
              t={t}
              savedSignatures={savedSignatures}
              onPick={handleSelectSavedSignature}
              onDelete={onDeleteSavedSignature}
              onNew={() => {
                setShowSigDropdown(false);
                setDialogOpen(true);
              }}
              onMouseEnter={openSig}
              onMouseLeave={scheduleCloseSig}
            />
          }
        />
      </div>
    </ArmHint>
  );
}
