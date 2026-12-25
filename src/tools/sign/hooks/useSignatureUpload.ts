import { useState, useRef, useEffect } from 'preact/hooks';
import { readPickedFile } from '#lib/files/readPickedFile.ts';
import { DocumentError, type Reportable } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { removeWhiteBackground, trimCanvas } from '../lib/signatureCanvas.ts';

/** The browser could not decode the picture picked for a signature. */
class SignPictureUndecodable extends DocumentError {
  constructor({ bytes, mime }: { bytes: number; mime: string }) {
    super('SignPictureUndecodable', 'the browser could not decode the signature picture', { bytes, pages: 1, mime });
  }
}

type PickedPicture = { bytes: number; mime: string };

/** Hands `loaded` the picked picture as a data URL, noting its size and type for a later report; `giveUp` when it cannot be read. */
async function readSignaturePicture(file: File, pickedRef: { current: PickedPicture }, loaded: (dataUrl: string) => void, giveUp: () => void) {
  // Also the ticket: a slow read never replaces a newer pick.
  const mine = { bytes: file.size, mime: file.type.split('/')[1] };
  pickedRef.current = mine;
  if (!file.type.startsWith('image/')) return giveUp();
  let bytes: ArrayBuffer;
  try {
    bytes = await readPickedFile(file, 'Sign');
  } catch {
    // expected: readPickedFile reported it; the dialog says so under the drop zone
    if (pickedRef.current === mine) giveUp();
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => {
    if (pickedRef.current === mine) loaded((e.target as FileReader).result as string);
  };
  reader.readAsDataURL(new Blob([bytes], { type: file.type }));
}

/**
 * Decodes `src` and runs `process` on it. Without a way out, a picture that cannot be processed said "Processing"
 * for good: it is reported and `giveUp` goes back to the picker.
 */
function processSignaturePicture(
  src: string,
  pickedRef: { current: PickedPicture },
  process: (img: HTMLImageElement) => void,
  giveUp: () => void,
) {
  const img = new Image();
  const fail = (error: Reportable) => {
    reportError('pdf_tool_run', error, 'signature_picture');
    giveUp();
  };
  img.onerror = () => fail(new SignPictureUndecodable(pickedRef.current));
  img.onload = () => {
    try {
      process(img);
    } catch (error) {
      // expected: not swallowed, reported; a full-size canvas can be refused or run out of memory
      fail(documentFailed('SignProcessPicture', error, { bytes: pickedRef.current.bytes, pages: 1, width: img.naturalWidth, height: img.naturalHeight }));
    }
  };
  img.src = src;
}

/** The picture picked for a signature, and the trimmed image made from it. */
export function useSignatureUpload() {
  const pickedRef = useRef<PickedPicture>({ bytes: 0, mime: 'none' });
  const [upload, setUpload] = useState<{ image: string } | 'failed' | null>(null);
  const uploadImage = upload && upload !== 'failed' ? upload.image : null;
  const [processedUploadImage, setProcessedUploadImage] = useState<string | null>(null);
  const [uploadAspectRatio, setUploadAspectRatio] = useState(1);
  const [removeBg, setRemoveBg] = useState(true);

  const giveUpUpload = () => setUpload('failed');

  // Process uploaded image (trim whitespace and remove background if enabled)
  useEffect(() => {
    if (!uploadImage) {
      setProcessedUploadImage(null);
      return;
    }
    processSignaturePicture(uploadImage, pickedRef, (img) => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);

      if (removeBg) {
        removeWhiteBackground(ctx, canvas.width, canvas.height);
      }

      const { dataUrl, aspectRatio } = trimCanvas(canvas);
      setProcessedUploadImage(dataUrl);
      setUploadAspectRatio(aspectRatio);
    }, giveUpUpload);
  }, [uploadImage, removeBg]);

  const handleUploadFile = async (file: File) => {
    setUpload(null);
    await readSignaturePicture(file, pickedRef, (image) => setUpload({ image }), giveUpUpload);
  };

  const clearUpload = () => {
    setUpload(null);
    setProcessedUploadImage(null);
  };

  return { upload, uploadImage, processedUploadImage, uploadAspectRatio, removeBg, setRemoveBg, handleUploadFile, clearUpload };
}
