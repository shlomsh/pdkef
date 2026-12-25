import { useState, useEffect } from 'preact/hooks';
import { getEditorPreference, setEditorPreference, subscribeToEditorPreference } from '#editor/workspace/preferenceStore.ts';

/** The signature pen's colour and thickness, the person's own across documents. */
export function useSignaturePen() {
  const [penColor, setPenColor] = useState('#000000');
  const [penThickness, setPenThickness] = useState(2.5);

  // The shared preference store keeps the signature dialog in the same local
  // user scope as the rest of the editor, including other tabs.
  useEffect(() => {
    const storedColor = getEditorPreference('penColor');
    if (storedColor) setPenColor(storedColor);
    const storedThickness = getEditorPreference('penThickness');
    if (storedThickness) setPenThickness(storedThickness);
    const stopColor = subscribeToEditorPreference('penColor', ({ value }) => {
      if (value) setPenColor(value);
    });
    const stopThickness = subscribeToEditorPreference('penThickness', ({ value }) => {
      if (value) setPenThickness(value);
    });
    return () => {
      stopColor();
      stopThickness();
    };
  }, []);

  const rememberPenColor = (color: string) => {
    setPenColor(color);
    setEditorPreference('penColor', color);
  };

  const rememberPenThickness = (thickness: number) => {
    setPenThickness(thickness);
    setEditorPreference('penThickness', thickness);
  };

  return { penColor, penThickness, rememberPenColor, rememberPenThickness };
}
