import { useState, useRef, useEffect } from 'preact/hooks';
import { useModalDialog } from '#shell/useModalDialog.ts';
import { HANDWRITING_FONTS } from '#editor/text/fonts.js';
import { englishSignMessages } from '../messages';
import type { SignMessages } from '#editor/registry/messages.ts';
import { copyOfDrawing, drawTypedSignature, trimCanvas } from '../lib/signatureCanvas.ts';
import { useSignaturePad } from '../hooks/useSignaturePad.ts';
import { useSignaturePen } from '../hooks/useSignaturePen.ts';
import { useSignatureUpload } from '../hooks/useSignatureUpload.ts';
import SignatureTabs, { type SignatureMode } from './signatureDialog/SignatureTabs.tsx';
import DrawTab from './signatureDialog/DrawTab.tsx';
import TypeTab from './signatureDialog/TypeTab.tsx';
import UploadTab from './signatureDialog/UploadTab.tsx';
import dialogStyles from '#shell/Dialog.module.css';

export default function SignatureDialog({
  isOpen,
  onClose,
  onSaveSignature,
  messages,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSaveSignature: (dataUrl: string, aspectRatio: number) => void;
  /** LOC-16 stage 2-5: optional and English-default, same shape as
   * SignToolbar.tsx's `messages` prop, so every existing (English) caller of
   * this dialog is unaffected. */
  messages?: Partial<SignMessages>;
}) {
  const t: SignMessages = { ...englishSignMessages, ...messages };
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  // States
  const [signatureMode, setSignatureMode] = useState<SignatureMode>('draw');
  const [typedName, setTypedName] = useState('');
  const [typeFont, setTypeFont] = useState(HANDWRITING_FONTS[0]);

  // These calls are in the order their effects must run: the pen preferences, the dialog's backdrop
  // fallback, the pad (which needs the dialog already open, for offsetWidth), the pen update, the upload.
  const { penColor, penThickness, rememberPenColor, rememberPenThickness } = useSignaturePen();

  useModalDialog(dialogRef, isOpen, onClose, { escape: false, fallback: false, syncOn: onClose, reportNativeClose: true });

  // Safari light-dismiss fallback
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleBackdropClick = (event: MouseEvent) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent = (
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width
      );

      if (!isDialogContent) {
        onClose();
      }
    };

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      dialog.addEventListener('click', handleBackdropClick);
    }

    return () => {
      dialog.removeEventListener('click', handleBackdropClick);
    };
  }, [isOpen, onClose]);

  const { canvasPadRef, hasDrawn, clearDrawing } = useSignaturePad(isOpen, signatureMode, penColor, penThickness);
  const picture = useSignatureUpload();
  const { processedUploadImage, uploadAspectRatio, clearUpload } = picture;

  // Save Signature Button Click
  const handleSaveSignature = async () => {
    let finalDataUrl: string | null = null;
    let finalAspectRatio = 1;

    if (signatureMode === 'draw') {
      const canvas = canvasPadRef.current;
      if (!canvas) return;
      
      const { dataUrl, aspectRatio } = trimCanvas(copyOfDrawing(canvas));
      finalDataUrl = dataUrl;
      finalAspectRatio = aspectRatio;
    } else if (signatureMode === 'type') {
      // Type signature mode
      if (!typedName.trim()) return;
      const { dataUrl, aspectRatio } = await drawTypedSignature(typedName, typeFont);
      finalDataUrl = dataUrl;
      finalAspectRatio = aspectRatio;
    } else if (signatureMode === 'upload') {
      if (!processedUploadImage) return;
      finalDataUrl = processedUploadImage;
      finalAspectRatio = uploadAspectRatio;
    }

    if (finalDataUrl) {
      onSaveSignature(finalDataUrl, finalAspectRatio);
      
      // Reset signature creation dialog states
      clearDrawing();
      setTypedName('');
      clearUpload();
    }
  };

  return (
    <dialog ref={dialogRef} className={dialogStyles.dialog} closedby="any" aria-labelledby="dialog-title">
      <div className={dialogStyles.header}>
        <h3 id="dialog-title">{t.createSignatureTitle}</h3>
        <button type="button" className={dialogStyles.close} data-editor-dialog-close onClick={onClose} aria-label={t.closeDialogLabel}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>

      <div className={dialogStyles.body}>
        <SignatureTabs t={t} mode={signatureMode} onSelect={setSignatureMode} />

        {signatureMode === 'draw' && (
          <DrawTab
            t={t}
            canvasPadRef={canvasPadRef}
            penColor={penColor}
            penThickness={penThickness}
            rememberPenColor={rememberPenColor}
            rememberPenThickness={rememberPenThickness}
            clearDrawing={clearDrawing}
          />
        )}

        {signatureMode === 'type' && (
          <TypeTab t={t} typedName={typedName} setTypedName={setTypedName} typeFont={typeFont} setTypeFont={setTypeFont} />
        )}

        {signatureMode === 'upload' && <UploadTab t={t} picture={picture} />}
      </div>

      <div className={dialogStyles.footer}>
        <button type="button" className={`${dialogStyles.button} ${dialogStyles.secondary}`} onClick={onClose}>
          {t.dialogCancelLabel}
        </button>
        <button
          type="button"
          className={`${dialogStyles.button} ${dialogStyles.primary}`}
          data-editor-signature-save
          onClick={handleSaveSignature}
          disabled={
            signatureMode === 'draw' ? !hasDrawn :
            signatureMode === 'type' ? !typedName.trim() :
            !processedUploadImage
          }
        >
          {t.saveSignatureLabel}
        </button>
      </div>
    </dialog>
  );
}
