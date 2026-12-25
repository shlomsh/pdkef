import { documentFailed } from '#lib/telemetry/failed.ts';
import { toolJobName } from './toolJobName.ts';

/** A dropped folder that could not be walked: nothing was added, so nothing about it is known. */
export const droppedFolderFailed = (tool: string | undefined, error: unknown) =>
  documentFailed(`${tool ? toolJobName(tool) : 'Shell'}ReadDroppedFolder`, error, { bytes: 'unknown', pages: 'unknown' });
