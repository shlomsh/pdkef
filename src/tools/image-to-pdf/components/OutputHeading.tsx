import { useState } from 'preact/hooks';
import OutputName from '#shell/OutputName.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import { useStacked } from '#shell/pageWorkspace/PhoneHeadRow.tsx';
import type { ImageToPdfMessages } from '../messages';

interface OutputHeadingProps {
  t: ImageToPdfMessages;
  name: string;
  pageCount: number;
  onRename: (next: string) => void;
}

/** The name the PDF downloads under, and its page count. */
function OutputHeading({ t, name, pageCount, onRename }: OutputHeadingProps) {
  return (
    <p class={workspaceStyles['doc-heading']} data-output-heading>
      <OutputName name={name} label={t.fileNameLabel} onRename={onRename} />
      <span class={workspaceStyles['doc-heading-count']}>· {pageCount} {pageCount === 1 ? t.pageCountOne : t.pageCountOther}</span>
    </p>
  );
}

/** The output's name, the person's own once they rename it, and its one heading: in the
 *  pinned first row below 1024px, over the pages from there. */
export function useOutputHeading(t: ImageToPdfMessages, defaultName: string, pageCount: number) {
  const [customName, setCustomName] = useState<string | null>(null);
  const stacked = useStacked();
  const name = customName ?? defaultName;
  const heading = <OutputHeading t={t} name={name} pageCount={pageCount} onRename={(next) => setCustomName(next && next !== defaultName ? next : null)} />;
  return { name, resetName: () => setCustomName(null), phone: stacked && heading, stage: !stacked && heading };
}
