import ArmHint from '#editor-ui/ArmHint.tsx';
import MarkIcon from '../MarkIcon.tsx';
import { toolButtonProps } from '../toolButtonProps.ts';
import type { buildToolCopy } from '../toolCopy.ts';
import type { SignMessages } from '#editor/registry/messages.ts';
import type { MarkGlyph, SignToolType } from '#editor/model/editorModel.ts';
import styles from '#editor-ui/SignToolbar.module.css';

/** The field-filling tools, Text, Date and Mark, each with its ArmHint. */
export default function FieldToolButtons({ t, toolCopy, selectedTool, toolLocked, nextMark, autoShowTool, armTool }: {
  t: SignMessages;
  toolCopy: ReturnType<typeof buildToolCopy>;
  selectedTool: SignToolType | null;
  toolLocked: boolean;
  /** What the next Mark placement draws. */
  nextMark: MarkGlyph;
  autoShowTool: string | null;
  armTool: (tool: string) => (event: MouseEvent) => void;
}) {
  // Text reads as chosen only when it is armed (SIGN-45): with nothing armed
  // a click on the page makes no text, and a second press disarms it through
  // the usual arming toggle.
  const textChosen = selectedTool === 'text';

  return (
    <>
      <ArmHint tool="text" label={t.textButton} action={toolCopy.text.action} locked={selectedTool === 'text' && toolLocked} autoShowTool={autoShowTool} hintTemplate={t.armHint} touchHintTemplate={t.armHintTouch}>
        <button
          type="button"
          {...toolButtonProps(textChosen, selectedTool === 'text' && toolLocked)}
          onClick={armTool('text')}
          aria-pressed={textChosen}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <polyline points="4 7 4 4 20 4 20 7" />
            <line x1="9" y1="20" x2="15" y2="20" />
            <line x1="12" y1="4" x2="12" y2="20" />
          </svg>
          <span className={styles.label}>{t.textButton}</span>
        </button>
      </ArmHint>

      <ArmHint tool="date" label={t.dateButton} action={toolCopy.date.action} locked={selectedTool === 'date' && toolLocked} autoShowTool={autoShowTool} hintTemplate={t.armHint} touchHintTemplate={t.armHintTouch}>
        <button
          type="button"
          {...toolButtonProps(selectedTool === 'date', toolLocked)}
          onClick={armTool('date')}
          aria-pressed={selectedTool === 'date'}
          // Labelled again, and present at every width. Date gave its
          // label up purely to pay for a third history control (the
          // removed change-history dialog's button): the labelled desktop
          // row had no room for three of them, and a calendar is as plain
          // a convention as an undo arrow, so the 43.9px this label costs
          // bought the row instead. With History gone the budget is back
          // and the label with it - nothing else in the row ever depended
          // on Date being icon-only.
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <span className={styles.label}>{t.dateButton}</span>
        </button>
      </ArmHint>

      <ArmHint tool="symbol" label={t.markButton} action={toolCopy.symbol.action} locked={selectedTool === 'symbol' && toolLocked} autoShowTool={autoShowTool} hintTemplate={t.armHint} touchHintTemplate={t.armHintTouch}>
        <button
          type="button"
          {...toolButtonProps(selectedTool === 'symbol', toolLocked)}
          onClick={armTool('symbol')}
          aria-pressed={selectedTool === 'symbol'}
        >
          <MarkIcon mark={nextMark} size={18} strokeWidth={2.5} />
          <span className={styles.label}>{t.markButton}</span>
        </button>
      </ArmHint>
    </>
  );
}
