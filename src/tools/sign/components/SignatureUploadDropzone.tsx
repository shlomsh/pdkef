import type { SignMessages } from '#editor/registry/messages.ts';
import pdfToolStyles from '#shell/PdfTool.module.css';
import styles from './SignatureDialog.module.css';

/** Where a signature picture is picked or dropped, with a line under it when the last one did not open (PDK-253). */
export default function SignatureUploadDropzone({ t, failed, onFile }: { t: SignMessages; failed: boolean; onFile: (file: File) => void }) {
  const take = (files: FileList | null | undefined) => {
    if (files && files.length > 0) onFile(files[0]);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    take(event.dataTransfer?.files);
  };
  // Emptied after each pick, so choosing the same file again (repaired, say) is a new pick.
  const onChange = (event: Event) => {
    const input = event.target as HTMLInputElement;
    take(input.files);
    input.value = '';
  };

  return (
    <>
      <label className={styles['upload-dropzone']} data-editor-upload-dropzone onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          <polyline points="17 8 12 3 7 8" />
          <line x1="12" y1="3" x2="12" y2="15" />
        </svg>
        <p>{t.uploadDropHint}</p>
        <span>{t.uploadFormatsHint}</span>
        <span>{t.uploadSizeHint}</span>
        <input type="file" accept="image/*" className={styles['upload-file-input']} onChange={onChange} />
      </label>
      {/* The region is there before its words, so a screen reader hears them arrive. */}
      <div role="status" className={pdfToolStyles['live-line']}>{failed && <p className={`${pdfToolStyles['hint-message']} ${pdfToolStyles.danger}`}>{t.uploadFailed}</p>}</div>
    </>
  );
}
