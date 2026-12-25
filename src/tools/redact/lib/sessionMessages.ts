import type { EditorSessionMessages } from '#editor-ui/hooks/useEditorFileSession.ts';
import type { RedactMessages } from '../messages.ts';
import type { ShellMessages } from '#shell/shellMessages.ts';

/** The shell's lines for a load that failed with the file fine. */
export type SessionShellLines = Pick<ShellMessages, 'offlineNotReady' | 'readerNotLoaded' | 'outOfMemory'>;

/**
 * The shared file session's announcements, in Redact's words. `shellLines` are the shell's, the same ones the island
 * shows on screen when a load fails offline, its reader did not load, or memory ran out.
 */
export function redactSessionMessages(t: RedactMessages, { offlineNotReady, readerNotLoaded, outOfMemory }: SessionShellLines): EditorSessionMessages {
  return {
    invalidPdf: t.invalidPdf,
    invalidImage: t.invalidImage,
    pictureLoadedTemplate: t.pictureLoadedTemplate,
    needsPassword: t.needsPassword,
    ownerRestricted: t.ownerRestricted,
    load: {
      loadFailed: t.pdfLoadFailed,
      restoredTemplate: t.pdfRestoredTemplate,
      loadedTemplate: t.pdfLoadedTemplate,
      offlineNotReady,
      readerNotLoaded,
      outOfMemory,
    },
  };
}
