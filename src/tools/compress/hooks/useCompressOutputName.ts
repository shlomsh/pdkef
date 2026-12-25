import { useState } from 'preact/hooks';
import { compressedFileName } from '../lib/outputName.ts';

export interface CompressOutputName {
  /** The editable part, its fixed extension, and both together: what Download, Share and the hand-offs use. */
  name: string;
  extension: string;
  fileName: string;
  /** '' goes back to the automatic name. */
  rename: (next: string) => void;
  renaming: boolean;
  setRenaming: (editing: boolean) => void;
}

/**
 * The output's name: `<source>-compressed` until the person types their own, which belongs to the file it
 * was typed for. The extension follows the output (`built`, the name the last build gave it). Renaming
 * never rebuilds: the name is no part of the build key.
 */
export function useCompressOutputName(file: File | null, built: string | undefined, kind: 'pdf' | 'image' | null): CompressOutputName {
  const [typed, setTyped] = useState<{ file: File; name: string } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const automatic = file ? built || compressedFileName(file.name, kind === 'image' ? 'image/jpeg' : 'application/pdf') : '';
  const dot = automatic.lastIndexOf('.');
  const extension = automatic.slice(dot);
  const own = typed && typed.file === file ? typed.name : null;
  const name = own ?? automatic.slice(0, dot);
  const rename = (next: string) => setTyped(file && next && next !== automatic.slice(0, dot) ? { file, name: next } : null);
  return { name, extension, fileName: file ? `${name}${extension}` : '', rename, renaming, setRenaming };
}
