// What the main thread and the page worker say to each other (SCAN-21). Blobs cross by reference, so
// no pixels are copied between the two.
import type { ScanFilter } from '../filters.ts';
import type { Quad } from '#lib/pageEnhance/quad.ts';
import type { Spine } from '#lib/pageEnhance/spine.ts';
import type { Pins, Sides } from '../edges/follow.ts';
import type { InspectedPhoto, ProcessedWithReport } from './steps.ts';

export type PageJob =
  | { kind: 'probe' }
  | { kind: 'inspect'; photo: Blob }
  | { kind: 'guess'; image: Blob }
  | { kind: 'trace'; image: Blob; quad: Quad; pins: Pins | null }
  | { kind: 'split'; image: Blob; spine: Spine }
  | { kind: 'process'; photo: Blob; quad: Quad; filter: ScanFilter; paperEdges: boolean; pins: Pins | null; fine: boolean };

/** What each job answers: the probe whether this worker can do the work as the main thread would. A
 * guess runs where the inspection does, so Auto-detect finds the corners a new photo was given. */
export type PageJobResult<J extends PageJob> = J extends { kind: 'probe' } ? boolean
  : J extends { kind: 'inspect' } ? InspectedPhoto
  : J extends { kind: 'guess' } ? Quad | null
  : J extends { kind: 'trace' } ? Sides | null
  : J extends { kind: 'split' } ? Quad[]
  : ProcessedWithReport;

export interface PageRequest { id: number; job: PageJob }
/** An error as it crosses back from the worker: a clone would lose a name of ours. */
export interface WorkerFailure { name: string; message: string; stack?: string }
/** A busy worker's sign of life, every HEARTBEAT_MS while a job runs; it carries no id and answers nothing. */
export interface PageHeartbeat { alive: true }
export const HEARTBEAT_MS = 5_000;
export type PageReply = { id: number; ok: true; value: unknown } | { id: number; ok: false; error: WorkerFailure };
