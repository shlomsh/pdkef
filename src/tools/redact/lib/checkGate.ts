/**
 * PDK-179: the seam between the export and the saved-file check. The export makes the file, then waits here: for
 * the check's verdict, and on a finding for the person's answer. The check lives with the details hook, which is
 * made after the export hook, so it plugs itself in through `check` rather than an argument.
 */
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import type { HoldReason } from '#lib/telemetry/usageEventSchema.ts';
import type { SavedPlace, UnreadParts } from './check/types.ts';
import type { SavedExport, UncheckedReason } from './saveStep.ts';
import type { CheckPart } from './exportTrace.ts';
import type { OnSaveProgress } from './saveWork.ts';

/** @testSeam clean: everything was read and nothing found. unread: nothing found, but these parts could not be read (PDK-251), so the copy goes and the person is told. found: something needs the person, and why; `clean` when file details are all of it, to take out without asking. unchecked: the check could not run, so it never blocks; as an object when the person is told why. */
export type CheckVerdict = 'clean' | 'unchecked' | { unread: UnreadParts } | { unchecked: UncheckedReason } | { found: readonly HoldReason[]; clean?: readonly SavedPlace[]; undeleted?: true };

/** What asking for a copy ends in: the copy, 'stopped' when the person let a held one go, null when it was not made. */
export type ExportResult = SavedExport | 'stopped' | null;

/** What the person chose for a held file; stale when the document moved on before they chose. */
export type HeldDecision =
  | { kind: 'anyway' }
  | { kind: 'fix'; result: Promise<ExportResult> }
  | { kind: 'stale' };

/** `onPart` hears how long each part of the check took, for the report of a slow save. */
export type CheckRun = (blob: Blob, onProgress: OnSaveProgress, onPart?: (part: CheckPart, ms: number) => void) => Promise<CheckVerdict>;

export interface CheckGate {
  /** The saved-file check, plugged in by useSavedFileCheck; null until it is. */
  check: CheckRun | null;
  verify: CheckRun;
  /** Waits for the person's answer about a held file. A new hold lets the one before it go as stale. */
  hold(): Promise<HeldDecision>;
  /** Answers the hold in place, if any; later answers to the same hold do nothing. */
  decide(decision: HeldDecision): void;
}

/** A copy asked for its check before the check had plugged itself in, so it left unchecked. */
class RedactCheckNotAttached extends DocumentError {
  constructor(bytes: number) {
    super('RedactCheckNotAttached', 'a copy left unchecked: no check was attached', { bytes, pages: 'unknown', stage: 'attach' });
  }
}

export function createCheckGate(): CheckGate {
  let answer: ((decision: HeldDecision) => void) | null = null;
  const gate: CheckGate = {
    check: null,
    verify: (blob, onProgress, onPart) => {
      if (gate.check) return gate.check(blob, onProgress, onPart);
      // A picture has no check to run.
      if (!blob.type.startsWith('image/')) reportError('redact', new RedactCheckNotAttached(blob.size), 'check_not_attached');
      return Promise.resolve('unchecked');
    },
    hold() {
      gate.decide({ kind: 'stale' });
      return new Promise((resolve) => { answer = resolve; });
    },
    decide(decision) {
      const resolve = answer;
      answer = null;
      resolve?.(decision);
    },
  };
  return gate;
}
