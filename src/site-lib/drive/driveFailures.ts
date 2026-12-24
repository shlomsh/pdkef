// Drive failures that throw nothing: an HTTP refusal, a half answer, a Google script that did not load.
// Facts are status, stage and size. Never a token, a file id or a name.
import { reportError } from '#lib/telemetry/errorReport.ts';
import { CodeError } from '#lib/telemetry/diagnosedError.ts';

type Stage = 'meta' | 'media' | 'start' | 'send' | 'folder' | 'load';

class DriveRequestFailed extends CodeError {
  constructor(name: string, what: string, stage: Stage, status: number | 'unknown', bytes: number | 'unknown') {
    super(name, what, { asset: 'drive', stage, status, bytes });
  }
}

export function reportDriveFailure(name: string, what: string, stage: Stage, status: number | 'unknown' = 'unknown', bytes: number | 'unknown' = 'unknown'): void {
  reportError('handoff', new DriveRequestFailed(name, what, stage, status, bytes), 'drive_request');
}
