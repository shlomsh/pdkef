import { useState, useRef, useEffect } from 'preact/hooks';
import SignaturePad from 'signature_pad';
import type { SignatureMode } from '../components/signatureDialog/SignatureTabs.tsx';

/** The drawing pad on the Draw tab's canvas. */
export function useSignaturePad(isOpen: boolean, signatureMode: SignatureMode, penColor: string, penThickness: number) {
  const canvasPadRef = useRef<HTMLCanvasElement | null>(null);
  const signaturePadRef = useRef<SignaturePad | null>(null);
  const [hasDrawn, setHasDrawn] = useState(false);

  // Draw Mode - Initialize the SignaturePad (smoothed bezier strokes,
  // pressure-aware, handles its own pointer/touch events on the canvas)
  useEffect(() => {
    if (!(isOpen && canvasPadRef.current && signatureMode === 'draw')) return;

    const canvas = canvasPadRef.current;
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    canvas.getContext('2d')!.scale(ratio, ratio);

    const pad = new SignaturePad(canvas, {
      penColor,
      minWidth: penThickness * 0.6,
      maxWidth: penThickness,
      backgroundColor: 'rgba(0,0,0,0)'
    });
    pad.addEventListener('endStroke', () => setHasDrawn(true));
    signaturePadRef.current = pad;
    setHasDrawn(false);

    return () => {
      pad.off();
      signaturePadRef.current = null;
    };
  }, [isOpen, signatureMode]);

  // Apply pen color/thickness changes to the live pad without resetting the canvas
  useEffect(() => {
    if (!signaturePadRef.current) return;
    signaturePadRef.current.penColor = penColor;
    signaturePadRef.current.minWidth = penThickness * 0.6;
    signaturePadRef.current.maxWidth = penThickness;
  }, [penColor, penThickness]);

  const clearDrawing = () => {
    signaturePadRef.current?.clear();
    setHasDrawn(false);
  };

  return { canvasPadRef, hasDrawn, clearDrawing };
}
