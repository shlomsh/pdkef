import type { AnalyticsTool } from '#lib/telemetry/usageEventSchema.ts';
import { useCallback, useState } from 'preact/hooks';
import type { ComponentType } from 'preact';
import type { PagePreviewDialogProps } from '../PagePreviewDialog.tsx';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed } from '#lib/telemetry/failed.ts';
import { toolJobName } from '../toolJobName.ts';

/* Which page is open large, and the dialog, loaded on the first opening. */
export function usePagePreview(tool: AnalyticsTool) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [PreviewDialog, setPreviewDialog] = useState<ComponentType<PagePreviewDialogProps> | null>(null);

  const openPreview = useCallback((index: number) => {
    setPreviewIndex(index);
    if (!PreviewDialog) {
      import('../PagePreviewDialog.tsx').then((module) => setPreviewDialog(() => module.default))
        .catch((err) => { reportError('chunk_load', codeFailed(`${toolJobName(tool)}LoadPreview`, err, { asset: 'chunk' }), 'import_preview_dialog'); });
    }
  }, [PreviewDialog, tool]);

  return { previewIndex, setPreviewIndex, PreviewDialog, openPreview };
}
