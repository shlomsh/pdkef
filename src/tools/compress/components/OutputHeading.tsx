import OutputName from '#shell/OutputName.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import type { CompressOutputName } from '../hooks/useCompressOutputName.ts';
import styles from '../PdfCompressTool.module.css';

interface OutputHeadingProps {
  output: CompressOutputName;
  /** The picked file's own name. */
  fileName: string;
  /** The file is handed back untouched, so there is no output to name. */
  passthrough: boolean;
  label: string;
}

/** The name the file downloads under, as the heading over its preview, as Split has it (UX guideline 5). */
export default function OutputHeading({ output, fileName, passthrough, label }: OutputHeadingProps) {
  return (
    <h2 class={workspaceStyles['doc-heading']} data-output-heading>
      {passthrough ? (
        <bdi class={styles['plain-name']}>{fileName}</bdi>
      ) : (
        <OutputName name={output.name} extension={output.extension} label={label} onRename={output.rename} onEditingChange={output.setRenaming} wrapOnPhone />
      )}
    </h2>
  );
}
