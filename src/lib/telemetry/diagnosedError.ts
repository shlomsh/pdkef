/**
 * An error we raise ourselves (a time limit, a stall, a stale code file, a blocked store): a specific name,
 * one sentence saying what happened, and the technical facts that explain it, so a report points at the
 * cause instead of repeating a fixed sentence. Facts are numbers, booleans and short code-shaped strings
 * (limits, elapsed times, counts, size and page-count bands, never exact sizes or page counts, hashes, build ids, step names), never document content,
 * a file name a person chose, or anything a person typed: `cleanFacts` drops whatever does not look like that.
 * They ride in the message, which every reader sees first, and as structured `facts` on the exception
 * event, which is what a query filters on and what groups an issue (exceptionEvent.ts).
 */

import { bandFact } from './factBands.ts';

type Fact = string | number | boolean;
export type Facts = Record<string, Fact>;

/** What an error of each pillar must say. A fact nobody can know where it is raised is written `'unknown'`, so leaving one out is a decision somebody can see. */
export type DocumentFacts = Facts & { bytes: number | 'unknown'; pages: number | 'unknown' };
/** `asset`: which part of our code: `pdfjs`, `pdf_lib`, `worker`, `font`, `camera`, `editor`, `sw_file`, `ui`... */
export type CodeFacts = Facts & { asset: string };
/** `op`: what was being done to the on-device store. */
export type WorkFacts = Facts & { op: 'open' | 'read' | 'write' | 'remove' | 'check'; bytes: number | 'unknown' };

const KEY = /^[a-z][a-z0-9_]{0,31}$/;
const TEXT = /^[\w.:+-]{1,64}$/;
// Was 12 until PDK-170: Merge's report and the editor's slow open both reached it, so a new fact vanished unsaid.
const MAX_FACTS = 24;

/** The facts safe to send, in their given order: snake_case keys, finite numbers, booleans, code-shaped strings. Pure. */
function cleanFacts(facts: unknown): Facts {
  const clean: Facts = {};
  if (!facts || typeof facts !== 'object') return clean;
  for (const [key, value] of Object.entries(facts)) {
    if (Object.keys(clean).length === MAX_FACTS) break;
    if (!KEY.test(key)) continue;
    if (typeof value === 'number' && Number.isFinite(value)) clean[key] = bandFact(key, value);
    else if (typeof value === 'boolean' || (typeof value === 'string' && TEXT.test(value))) clean[key] = value;
  }
  return clean;
}

const withFacts = (what: string, facts: Facts): string => {
  const text = Object.entries(facts).map(([key, value]) => `${key}=${value}`).join(' ');
  return text ? `${what}: ${text}` : what;
};

/** The three things that can go wrong, one per pillar of the app. */
type Pillar = 'document' | 'code' | 'work';

type Options = ErrorOptions & { limitMs?: number };

/**
 * The base of every error we raise ourselves. Never raised directly, and never subclassed directly either: every
 * case derives from its pillar's base (DocumentError, CodeError, WorkError) and is its own class with its own
 * constructor parameters (PdfOpenTimedOut, ScanPageWorkerRetired, StaleCodeFileServed...), so a report's name says
 * exactly what went wrong and its pillar says where to look. The name is passed as a literal because minification
 * renames classes. A case that is a time limit passes `limitMs`; `withDeadline` and `watchStep` read it.
 */
abstract class DiagnosedError extends Error {
  readonly pillar: Pillar;
  readonly what: string;
  readonly limitMs?: number;
  facts: Facts;

  protected constructor(pillar: Pillar, name: string, what: string, facts: Facts = {}, { limitMs, ...options }: Options = {}) {
    const clean = cleanFacts(limitMs === undefined ? facts : { limit_ms: limitMs, ...facts });
    super(withFacts(what, clean), options);
    this.pillar = pillar;
    this.name = name;
    this.what = what;
    this.facts = clean;
    if (limitMs !== undefined) this.limitMs = limitMs;
  }

  /** Facts learnt after the error was made (it is often made early, so its stack names the caller). */
  add(facts: Facts): this {
    this.facts = cleanFacts({ ...this.facts, ...facts });
    this.message = withFacts(this.what, this.facts);
    return this;
  }
}

/**
 * What `reportError` takes: an error of ours, or one the helpers in `failed.ts` handed back untouched. A caught value is
 * neither, so it does not compile until it has a name.
 */
export type Reportable = DiagnosedError;

/** A case that is a time limit, as `withDeadline` and `watchStep` take it. */
export type TimedError = DiagnosedError & { readonly limitMs: number };

/** Pillar one, the person's file: opening, reading, rendering or writing a PDF or picture they gave us. */
export abstract class DocumentError extends DiagnosedError {
  protected constructor(name: string, what: string, facts: DocumentFacts, options: Options = {}) {
    super('document', name, what, facts, options);
  }
}

/** Pillar two, our code: the code itself, how it reached the device (cached files, workers, fonts) and the browser it runs in. */
export abstract class CodeError extends DiagnosedError {
  protected constructor(name: string, what: string, facts: CodeFacts, options: Options = {}) {
    super('code', name, what, facts, options);
  }
}

/** Pillar three, the person's work: the changes they made and the on-device store that keeps them across a pause. */
export abstract class WorkError extends DiagnosedError {
  protected constructor(name: string, what: string, facts: WorkFacts, options: Options = {}) {
    super('work', name, what, facts, options);
  }
}

/** The pillar, sentence and facts a DiagnosedError carries; undefined for any other value. Pure. */
export function diagnosisOf(error: unknown): Diagnosis | undefined {
  return error instanceof DiagnosedError ? { pillar: error.pillar, what: error.what, facts: error.facts } : undefined;
}

export type Diagnosis = { pillar: Pillar; what: string; facts: Facts };
