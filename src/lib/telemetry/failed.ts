/**
 * How a caught error becomes a named one. The name says which job failed and why, so a list of names reads as a list
 * of what happened: `SignExportOutOfMemory`, `MergeAddFileNotFound`, `RedactOpenPdfDamaged`. One helper per pillar;
 * each demands the facts its pillar needs, and a fact nobody can know there is written `'unknown'`, never left out.
 *
 *   reportError('sign_export', documentFailed('SignExport', err, { bytes, pages, marks }), 'export');
 *
 * `reportError` takes only what these return, or an error class of our own (diagnosedError.ts).
 */
import { chunkFileName } from './chunkFileName.ts';
import {
  CodeError, DocumentError, WorkError, diagnosisOf,
  type CodeFacts, type DocumentFacts, type Facts, type Reportable, type WorkFacts,
} from './diagnosedError.ts';
import { errorName } from './errorIdentity.ts';
import { IGNORED_ERROR_NAMES, dropCause, isPdfLibEncryptedError } from './errorReport.ts';

/** Why it failed: the word that ends the name, and what a reader sees. The first that fits wins. Kept short: every page carries this (budget: /open/). */
const CAUSES: [word: string, says: string, fits: (name: string, cause: string | undefined) => boolean][] = [
  ['CodeNotLoaded', 'a code file did not load', (_, cause) => cause === 'module_load'],
  ['OutOfMemory', 'no memory left', (_, cause) => cause === 'memory'],
  ['FileNotFound', 'the file is gone', (name) => name === 'NotFoundError'],
  ['FileUnreadable', 'the file could not be read', (name, cause) => name === 'NotReadableError' || cause === 'file_read'],
  ['StorageFull', 'no room left', (name) => name === 'QuotaExceededError'],
  ['PdfDamaged', 'the PDF is damaged', (name) => /^(?:InvalidPDF|MissingPDF)Exception$|^FormatError$/.test(name)],
  ['PictureUndecodable', 'the picture could not be decoded', (name) => name === 'EncodingError'],
  ['NotCloneable', 'a value could not be copied', (name) => name === 'DataCloneError'],
  ['WrongState', 'closed or not ready', (name) => /^(?:InvalidState|TransactionInactive|InvalidAccess)Error$/.test(name)],
  ['NetworkFailed', 'a request failed', (name, cause) => name === 'NetworkError' || cause === 'network'],
  ['TimedOut', 'it took too long', (name) => name === 'TimeoutError'],
  ['CodeBroke', 'the code threw', (name) => /^(?:Type|Range|Reference|Syntax)Error$/.test(name)],
];

const JOB = /^[A-Z][A-Za-z0-9]{2,39}$/;
const toError = (thrown: unknown): Error => (thrown instanceof Error ? thrown : new Error(`a ${typeof thrown} was thrown, not an error`));

function named(job: string, error: Error, facts: Facts, ofFile = false): [name: string, what: string, facts: Facts, options: ErrorOptions] {
  const failedWith = errorName(error);
  const hit = CAUSES.find(([, , fits]) => fits(failedWith, dropCause(error)));
  // Only a document job knows the missing thing was the file; the store and the page throw the same names.
  const about = hit && !ofFile && hit[0].startsWith('File') ? [hit[0].slice(4), 'something it needed was missing'] : hit;
  const chunk = hit?.[0] === 'CodeNotLoaded' ? chunkFileName(error) : undefined;
  return [
    `${JOB.test(job) ? job : 'Job'}${about?.[0] ?? 'Failed'}`,
    about?.[1] ?? 'no name for this yet',
    { ...facts, failed_with: failedWith, ...(chunk ? { chunk } : {}) },
    { cause: error },
  ];
}

/** A pillar's base, raised as it is: the job gives the name a class of its own would. Abstract only to the type checker. */
type Pillar = new (...args: ReturnType<typeof named>) => Reportable;

/**
 * One of ours keeps its name and gains the facts it lacks (an `'unknown'` never hides a known value). A cancellation,
 * a refused permission and a protected PDF are handed back as they are: reporting leaves those out by name.
 */
function wrap(Base: unknown, job: string, thrown: unknown, facts: Facts): Reportable {
  const own = diagnosisOf(thrown);
  if (own) {
    const news = Object.entries({ ...facts, job }).filter(([key, value]) => !(key in own.facts) || (own.facts[key] === 'unknown' && value !== 'unknown'));
    return (thrown as DocumentError).add(Object.fromEntries(news));
  }
  const error = toError(thrown);
  if (IGNORED_ERROR_NAMES.has(errorName(error)) || isPdfLibEncryptedError(error)) return error as Reportable;
  return new (Base as Pillar)(...named(job, error, facts, Base === DocumentError));
}

/** A job on the person's file failed: opening, reading, drawing or writing it. */
export const documentFailed = (job: string, error: unknown, facts: DocumentFacts): Reportable => wrap(DocumentError, job, error, facts);
/** Our own code failed, with no file at fault: a chunk, a worker, a font, the camera, the editor. */
export const codeFailed = (job: string, error: unknown, facts: CodeFacts): Reportable => wrap(CodeError, job, error, facts);
/** Keeping or bringing back the person's work failed. */
export const workFailed = (job: string, error: unknown, facts: WorkFacts): Reportable => wrap(WorkError, job, error, facts);

/** A count or size that may not be known here: 0 and undefined both mean nobody read it yet. */
export const known = (value: number | null | undefined): number | 'unknown' => value || 'unknown';
