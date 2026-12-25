import { useEffect, useState } from 'preact/hooks';
import type { ComponentType } from 'preact';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed } from '#lib/telemetry/failed.ts';
import type { PageGridProps } from '../pageGrid/PageGrid.tsx';
import { toolJobName } from '../toolJobName.ts';

/**
 * The page grid, loaded through a dynamic import() once a file is open, so the grid, its
 * preview dialog and Sortable stay off the eager graph check-page-weight.js measures.
 * Null until it arrives.
 */
export function useLazyPageGrid(fileOpen: boolean, tool: string): ComponentType<PageGridProps> | null {
  const [PageGrid, setPageGrid] = useState<ComponentType<PageGridProps> | null>(null);
  useEffect(() => {
    if (!fileOpen || PageGrid) return undefined;
    let cancelled = false;
    import('../pageGrid/PageGrid.tsx')
      .then((module) => { if (!cancelled) setPageGrid(() => module.default); })
      .catch((err) => reportError('pdf_render', codeFailed(`${toolJobName(tool)}LoadPageGrid`, err, { asset: 'chunk' }), 'load_page_grid'));
    return () => { cancelled = true; };
  }, [fileOpen, PageGrid]);
  return PageGrid;
}
