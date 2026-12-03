import { isOfflineEngineFailure } from '#lib/pdf/offlineEngineFailure.ts';
import { handOffChunkFailure } from '#lib/app/chunkFailureHandoff.ts';
import { UnreadablePdfError, WrongPasswordError } from './security.js';

/**
 * What a failed file open or run means. 'reloading' (PDK-134): online stale-build chunk failure, the page
 * is reloading onto the current build, so show nothing and report nothing. 'offline' (MEM-44): shown
 * alone, never reported. 'error': an ordinary failure. Dispatches the hand-off event as a side effect.
 */
export function classifyOpenFailure(error: unknown, deps: { online: boolean; target?: EventTarget }): 'reloading' | 'offline' | 'error' {
  if (handOffChunkFailure(error, { ...deps, onlyThisFileOpen: true })) return 'reloading';
  return isOfflineEngineFailure(error, deps.online) ? 'offline' : 'error';
}

interface RunFailureLines {
  wrongPassword: string;
  damaged: string;
  unlockFailed: string;
  protectFailed: string;
  errorFallback: string;
  incorrectPassword: string;
  offline: string;
}

/** The error line and the screen-reader announcement for a failed unlock or protect run. */
export function describeRunFailure(error: unknown, mode: string, kind: 'offline' | 'error', lines: RunFailureLines): { text: string; announcement: string } {
  const unlockText = error instanceof UnreadablePdfError ? lines.damaged : lines.unlockFailed;
  const text = kind === 'offline' ? lines.offline
    : mode !== 'unlock' ? lines.protectFailed
      : error instanceof WrongPasswordError ? lines.wrongPassword : unlockText;
  if (error instanceof WrongPasswordError) return { text, announcement: lines.incorrectPassword };
  const announcement = kind === 'offline' ? lines.offline
    : mode === 'unlock' ? unlockText : (error as Error).message || lines.errorFallback;
  return { text, announcement };
}
