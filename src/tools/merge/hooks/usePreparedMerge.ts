import { useRef } from 'preact/hooks';
import { mergePdfs, MergeFileError } from '../lib/merge.js';
import { reportableCause } from '../lib/reportableCause.ts';
import { toMergeMap } from '../lib/mergePlan.ts';
import { outputPageCount, planKey, type PlanEntry } from '#lib/pages/pagePlan.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { deriveFileKind } from '#lib/handoff/fileKind.js';
import { type QuietPolicy } from '#lib/output/quietPrepare.ts';
import { usePreparedOutput, type PreparedOutput, type PreparedStatus } from '#lib/output/usePreparedOutput.ts';

/* The quiet-background build lives in src/lib/output/usePreparedOutput.ts; this is
   the merge half: when the set is mergeable, what its state key is, and how
   a merge is built and its failures reported. */

export type { PreparedStatus };

export interface PreparedMergeInput {
  /** The files in list order; `null` while a set is not mergeable yet
   * (fewer than two files, a page count still being read, a file that
   * cannot take part). Passing null puts the hook in `idle`. */
  files: File[] | null;
  plan: PlanEntry[];
  fileIds: number[];
  addPageNumbers: boolean;
  title: string;
  /** Tests shorten the wait; the tool never passes it. */
  quietPolicy?: QuietPolicy;
}

export type PreparedMerge = Omit<PreparedOutput, 'error'> & { error: MergeFileError | Error | null };

// Pure decision helper, exported for the unit tests: the input is mergeable
// when every file is present and there is at least one output page.
export function isMergeable(input: Pick<PreparedMergeInput, 'files' | 'plan'>): boolean {
  return !!input.files && input.files.length >= 2 && outputPageCount(input.plan) > 0;
}

export function usePreparedMerge(input: PreparedMergeInput): PreparedMerge {
  const { files, plan, fileIds, addPageNumbers, title, quietPolicy } = input;
  /** What the next build reads; always the inputs of the current key. */
  const inputsRef = useRef({ files, plan, fileIds, addPageNumbers, title });
  inputsRef.current = { files, plan, fileIds, addPageNumbers, title };

  // `fileIds` and `files` are rebuilt by the caller only when the set really
  // changes (see PdfMergeTool's useMemo), so they are stable across renders
  // that change nothing.
  const key = isMergeable({ files, plan })
    ? `${fileIds.join(',')}|${planKey(plan)}|${addPageNumbers ? 1 : 0}|${title}`
    : null;

  return usePreparedOutput({
    key,
    job: 'MergeBuild',
    quietPolicy,
    build: async (signal, onProgress) => {
      const { files: sourceFiles, plan: p, fileIds: ids, addPageNumbers: numbers, title: t } = inputsRef.current;
      const blob = await mergePdfs(
        sourceFiles as File[],
        { plan: toMergeMap(p, ids), addPageNumbers: numbers, title: t },
        onProgress,
        signal,
      );
      return { blob, pageCount: outputPageCount(p) };
    },
    facts: () => {
      const { files: sourceFiles, plan: p } = inputsRef.current;
      const sources = sourceFiles ?? [];
      return { bytes: sources.reduce((sum, f) => sum + f.size, 0), files: sources.length, pages: outputPageCount(p) };
    },
    onBuildError: (error, _reportable, wrap) => {
      const cause = reportableCause(error);
      if (!cause) return;
      // Which file it was, when the merge knows (MergeFileError): a position and a kind, never its name.
      const index = error instanceof MergeFileError ? error.fileIndex : undefined;
      const file = index === undefined ? undefined : inputsRef.current.files?.[index];
      const named = wrap(cause);
      reportError('pdf_tool_run', file
        ? documentFailed('MergeBuild', named, { bytes: 'unknown', pages: 'unknown', file_index: index!, kind: deriveFileKind(file) ?? 'other', file_bytes: file.size })
        : named, 'build_merge');
    },
  });
}
