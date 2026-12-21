import { DocumentError } from '#lib/telemetry/diagnosedError.ts';

/** A Highlight download, share or Drive save still being made after a minute (PDK-168). */
export class HighlightExportStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs }: { limitMs: number }) {
    super('HighlightExportStalled', 'a Highlight download is taking longer than expected', {}, { limitMs });
  }
}
