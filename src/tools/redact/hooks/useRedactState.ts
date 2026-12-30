import { useReducer, useState } from 'preact/hooks';
import { unsupportedBrowser } from '#lib/app/browserSupport.ts';
import { pageBand, sizeBand } from '#lib/telemetry/factBands.ts';
import { acceptedSource } from '#lib/handoff/fileArrival.ts';
import { createActionLog, type ActionLog } from '../lib/actionLog.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';
import { plainAction } from '../lib/plainActions.ts';
import { redactReducer, type RedactAction, type RedactState } from '../state/redactState.ts';

/**
 * The island's state and its `dispatch`, with every step also noted as a plain fact. The one place that hears them all, so no handler
 * reports for itself. The state each step leads to is worked out here once more, because two steps can come before a render.
 */
export default function useRedactState(): { state: RedactState; dispatch: (action: RedactAction) => void; log: ActionLog } {
  const [state, reduce] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
  const [heard] = useState(() => {
    const log = createActionLog();
    let now = state;
    return {
      log,
      dispatch: (step: RedactAction) => {
        reduce(step);
        try {
          const before = now;
          now = redactReducer(before, step);
          const old = step.type === 'FILE_INITIALIZED' && unsupportedBrowser(navigator);
          if (old) void log.noteWithoutFile({ action: 'see_old_browser_notice', browser: old.browser }); // reason: it catches everything itself
          const did = plainAction(step, before, now);
          const { file } = now.document;
          if (!did || !file) return;
          const opened = did.action === 'open_file' ? { action: did.action, source: acceptedSource(), pages: pageBand(now.document.numPages), size: sizeBand(file.size) } : null;
          log.note(file, opened ?? did, now.edits.elements.length);
        } catch {
          // expected: analytics must never alter the document workflow
        }
      },
    };
  });
  return { state, ...heard };
}
