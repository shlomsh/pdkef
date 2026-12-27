import { useEffect, useRef } from 'preact/hooks';
import { finishJob, openJob, type DocumentJob } from '#lib/drafts/documentJob.ts';
import { sourceIdForBytes } from '#lib/drafts/draftStore.ts';
import { documentStart, reportDocument } from '#lib/telemetry/productAnalytics.ts';
import type { DocumentStage } from '#lib/telemetry/usageEventSchema.ts';
import { ageBand, opensBand } from '../lib/leftBands.ts';
import type { RedactState } from '../state/redactState.ts';

function report(stage: DocumentStage, { source, visit, opens, startedAt }: DocumentJob): void {
  reportDocument('redact', {
    stage, ...(source ? { source } : {}), ...(visit ? { visit } : {}),
    ...(stage === 'started' ? {} : { opens: opensBand(opens), age: ageBand(Date.now() - startedAt) }),
  });
}

/**
 * PDK-281: counts a document once from its first opening to its first finished copy, across tabs and visits. Returns what
 * to call once the open file is stored on the device: a file that could not be stored is not counted at all.
 */
export default function useDocumentJob({ document: { file }, save }: RedactState): (bytes: ArrayBuffer) => void {
  const saved = save.at === 'saved';
  const now = useRef({ file, saved });
  now.current = { file, saved };
  const opened = useRef<{ file: File | null; id: string } | null>(null);

  const finish = async () => {
    const job = opened.current;
    if (!job || !now.current.saved || job.file !== now.current.file) return;
    const finished = await finishJob('redact', job.id);
    if (finished) report('finished', finished);
  };
  const open = async (bytes: ArrayBuffer) => {
    const { file: opening } = now.current;
    const start = documentStart();
    // expected: the bytes cannot be hashed (reported in draftSourceId.ts), nothing is counted
    const id = await sourceIdForBytes(bytes).catch(() => null);
    if (!id) return;
    const job = await openJob('redact', id, start);
    if (job) report(job.opens === 1 ? 'started' : 'reopened', job);
    opened.current = { file: opening, id };
    await finish(); // a copy made before the file was stored
  };
  useEffect(() => { void finish(); }, [file, saved]); // reason: the store reports its own failure
  return (bytes) => { void open(bytes); }; // reason: as above
}
