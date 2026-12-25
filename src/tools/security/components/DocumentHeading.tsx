import { useState } from 'preact/hooks';
import OutputName from '#shell/OutputName.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import type { SecurityMessages } from '../messages.ts';
import { outputFileName } from '../lib/outputName.ts';
import styles from '../PdfSecurityTool.module.css';

/** The output's name: the automatic one, or the person's own for the file it was typed for. */
export function useOutputTitle(file: File | null, mode: string | null) {
  const [typed, setTyped] = useState<{ file: File; name: string } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const automatic = file && mode ? outputFileName(file.name, mode).replace(/\.pdf$/, '') : '';
  const title = typed && typed.file === file ? typed.name : automatic;
  const rename = (next: string) => setTyped(file && next && next !== automatic ? { file, name: next } : null);
  return { title, fileName: automatic ? `${title}.pdf` : '', rename, renaming, setRenaming };
}

interface DocumentHeadingProps {
  t: SecurityMessages;
  /** Null until the file's protection is known: then the picked file's own name shows. */
  output: ReturnType<typeof useOutputTitle> | null;
  pickedName?: string;
}

/** The output's name over its preview (UX guideline 20). */
export default function DocumentHeading({ t, output, pickedName }: DocumentHeadingProps) {
  return (
    <h2 class={`${workspaceStyles['doc-heading']} ${styles.heading}`} data-output-heading>
      {output ? (
        <OutputName name={output.title} label={t.fileNameLabel} onRename={output.rename} onEditingChange={output.setRenaming} wrapOnPhone />
      ) : (
        <bdi class={styles['plain-name']}>{pickedName}</bdi>
      )}
    </h2>
  );
}
