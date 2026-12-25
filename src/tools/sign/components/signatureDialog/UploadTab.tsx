import type { SignMessages } from '#editor/registry/messages.ts';
import type { useSignatureUpload } from '../../hooks/useSignatureUpload.ts';
import SignatureUploadDropzone from '../SignatureUploadDropzone.tsx';
import styles from '../SignatureDialog.module.css';

/** The picker for a signature picture, then the picture as it will be saved. */
export default function UploadTab({ t, picture }: { t: SignMessages; picture: ReturnType<typeof useSignatureUpload> }) {
  const { upload, uploadImage, processedUploadImage, removeBg, setRemoveBg, handleUploadFile, clearUpload } = picture;
  return (
    <div className={styles['upload-container']}>
      {!uploadImage ? (
        <SignatureUploadDropzone t={t} failed={upload === 'failed'} onFile={(file) => void handleUploadFile(file) /* reason: it catches its own read failure */} />
      ) : (
        <div className={styles['upload-result']}>
          <div className={styles['upload-preview']}>
            {processedUploadImage ? (
              <img src={processedUploadImage} alt={t.uploadedPreviewAlt} />
            ) : (
              <p className={styles['upload-processing']}>{t.processingSignature}</p>
            )}
          </div>
          <div className={styles['upload-actions-row']}>
            <div className={styles['upload-options']}>
              <label>
                <input
                  type="checkbox"
                  checked={removeBg}
                  onChange={(e) => setRemoveBg((e.target as HTMLInputElement).checked)}
                />
                {t.removeWhiteBackgroundLabel}
              </label>
            </div>
            <button type="button" className={`${styles.clear} ${styles['clear-inline']}`} onClick={clearUpload}>
              {t.changeImageLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
