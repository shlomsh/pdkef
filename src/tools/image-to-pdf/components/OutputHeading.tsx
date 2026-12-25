import OutputName from '#shell/OutputName.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import type { ImageToPdfMessages } from '../messages';

interface OutputHeadingProps {
  t: ImageToPdfMessages;
  name: string;
  pageCount: number;
  onRename: (next: string) => void;
}

/** The name the PDF downloads under, and its page count. */
export default function OutputHeading({ t, name, pageCount, onRename }: OutputHeadingProps) {
  return (
    <p class={workspaceStyles['doc-heading']} data-output-heading>
      <OutputName name={name} label={t.fileNameLabel} onRename={onRename} />
      <span class={workspaceStyles['doc-heading-count']}>· {pageCount} {pageCount === 1 ? t.pageCountOne : t.pageCountOther}</span>
    </p>
  );
}
