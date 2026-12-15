import { DocumentError } from '../telemetry/diagnosedError.ts';

/** Opening a PDF (pdf.js import, parse or permissions) hit its time limit. `purpose` is a code-shaped name for the caller. */
export class PdfOpenTimedOut extends DocumentError {
  declare readonly limitMs: number;

  constructor({ purpose, limitMs, bytes, stage, restored, taskStarted }: {
    purpose: string;
    limitMs: number;
    bytes: number;
    stage?: string;
    restored?: boolean;
    taskStarted?: boolean;
  }) {
    super(
      'PdfOpenTimedOut',
      `PDF open for ${purpose} hit its time limit`,
      {
        purpose,
        bytes,
        ...(stage !== undefined ? { stage } : {}),
        ...(restored !== undefined ? { restored } : {}),
        ...(taskStarted !== undefined ? { task_started: taskStarted } : {}),
      },
      { limitMs },
    );
  }
}
