import type { AnalyticsTool } from '#lib/telemetry/usageEventSchema.ts';
import type { PlanEntry } from '#lib/pages/pagePlan.ts';
import { type PageGridMessages } from '../shellMessages';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { previewActionsFor } from './previewActions.ts';
import type { PreviewTarget } from '../PagePreviewDialog.tsx';
import type { usePagePreview } from './usePagePreview.ts';
import type { DrawPage, GridSource } from './useThumbnailSources.ts';

type PageGridPreviewProps = Pick<ReturnType<typeof usePagePreview>, 'previewIndex' | 'setPreviewIndex' | 'PreviewDialog'> & {
  tool: AnalyticsTool;
  plan: PlanEntry[];
  fileById: (id: number) => GridSource | undefined;
  outputTotal: number;
  drawPage: DrawPage;
  rotate: (key: string, position: number, delta?: 90 | -90) => void;
  toggleSkip: (key: string, position: number) => void;
  messages: PageGridMessages;
};

export default function PageGridPreview({
  previewIndex, setPreviewIndex, PreviewDialog, tool, plan, fileById, outputTotal, drawPage, rotate, toggleSkip, messages: t,
}: PageGridPreviewProps) {
  // Review P2: the preview dialog's title used to count the raw plan
  // (previewIndex + 1 of plan.length), which disagreed with the heading and
  // every cell's own aria-label - both of which count OUTPUT pages, showing
  // a skipped page as the position it would take. This mirrors that same
  // counter up to `index`, so a skipped page previewed still says "would be
  // page N" and the total always matches the heading's "N pages" figure.
  // Previous/Next stay keyed to the raw plan index (atStart/atEnd) rather
  // than to this position, since a skipped page's position can equal or
  // exceed the output total without it being the last page in the plan.
  const outputPositionAt = (index: number): number => {
    let counter = 0;
    for (let i = 0; i <= index; i += 1) if (!plan[i].skipped) counter += 1;
    return plan[index].skipped ? counter + 1 : counter;
  };

  const previewTarget: PreviewTarget | null = (() => {
    if (previewIndex == null) return null;
    const entry = plan[previewIndex];
    const file = entry ? fileById(entry.fileId) : undefined;
    if (!entry || !file) return null;
    return {
      source: file,
      pageIndex: entry.pageIndex,
      rotation: entry.rotation,
      title: formatMessage(t.previewTitle, { number: outputPositionAt(previewIndex), total: outputTotal }),
      atStart: previewIndex <= 0,
      atEnd: previewIndex >= plan.length - 1,
    };
  })();

  return PreviewDialog ? (
    <PreviewDialog
      tool={tool}
      target={previewTarget}
      drawPage={drawPage}
      onClose={() => setPreviewIndex(null)}
      onStep={(delta) => setPreviewIndex((current) => (current == null ? null : Math.max(0, Math.min(plan.length - 1, current + delta))))}
      actions={previewTarget && plan[previewIndex as number] ? previewActionsFor(t, plan[previewIndex as number].skipped, outputPositionAt(previewIndex as number), {
        onRotate: (delta) => rotate(plan[previewIndex as number].key, outputPositionAt(previewIndex as number), delta),
        onToggleHidden: () => toggleSkip(plan[previewIndex as number].key, outputPositionAt(previewIndex as number)),
      }) : undefined}
      messages={{ close: t.previewClose, previous: t.previewPrev, next: t.previewNext, loading: t.previewLoading, failed: t.previewFailed }}
    />
  ) : null;
}
