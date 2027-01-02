import pdfToolStyles from '#shell/PdfTool.module.css';
import railStyles from './MergeRail.module.css';
import type { MergeMessages } from '../messages';
import type { BeforeInstallPromptEvent } from '../state/mergeState.ts';

interface MergeRailNoteProps {
  handoffFailed: boolean;
  /** Due, and the file has just been saved. */
  showInstallLine: boolean;
  installPrompt: BeforeInstallPromptEvent | null;
  onIos: boolean;
  onInstall: () => void;
  t: MergeMessages;
}

/** The lines that come and go around Download. Their slot keeps them from moving it. */
export default function MergeRailNote({ handoffFailed, showInstallLine, installPrompt, onIos, onInstall, t }: MergeRailNoteProps) {
  return (
    <>
      {handoffFailed && (
        <p class={`${pdfToolStyles['hint-message']} ${pdfToolStyles.danger}`} role="status">{t.handoffFailed}</p>
      )}

      {showInstallLine && (
        <p class={railStyles['install-line']} data-install-line>
          {t.installLine}{' '}
          {installPrompt ? (
            t.installWithPrompt.split('{install}').map((part, index) =>
              index === 0 ? part : (
                <>
                  <button type="button" class={pdfToolStyles['quiet-link']} onClick={onInstall}>{t.installLink}</button>
                  {part}
                </>
              ))
          ) : onIos ? t.installIos : t.installOther}
        </p>
      )}
    </>
  );
}
