import OutputName from '#shell/OutputName.tsx';
import { workspaceStyles } from '#shell/pageWorkspace/PageWorkspace.tsx';
import { useStacked } from '#shell/pageWorkspace/PhoneHeadRow.tsx';
import type { ImageToPdfMessages } from '../messages';

interface OutputHeadingProps {
  t: ImageToPdfMessages;
  name: string;
  defaultName: string;
  pageCount: number;
  /** The person's own name, or null when it is the default one again. */
  onRename: (custom: string | null) => void;
}

/** The name the PDF downloads under, and its page count. */
function OutputHeading({ t, name, defaultName, pageCount, onRename }: OutputHeadingProps) {
  return (
    <p class={workspaceStyles['doc-heading']} data-output-heading>
      <OutputName name={name} label={t.fileNameLabel} onRename={(next) => onRename(next && next !== defaultName ? next : null)} />
      <span class={workspaceStyles['doc-heading-count']}>· {pageCount} {pageCount === 1 ? t.pageCountOne : t.pageCountOther}</span>
    </p>
  );
}

/** One heading: in the pinned first row below 1024px, over the pages from there. */
export function useOutputHeading(props: OutputHeadingProps) {
  const stacked = useStacked();
  const heading = <OutputHeading {...props} />;
  return { phone: stacked && heading, stage: !stacked && heading };
}
