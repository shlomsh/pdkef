import { DocumentError } from '#lib/telemetry/diagnosedError.ts';

/** A Sign download or hand-off still being made after a minute (PDK-168). */
export class SignExportStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs, bytes, pages }: { limitMs: number; bytes: number | 'unknown'; pages: number | 'unknown' }) {
    super('SignExportStalled', 'a Sign download is taking longer than expected', { bytes, pages }, { limitMs });
  }
}
