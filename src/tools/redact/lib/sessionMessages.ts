import type { EditorSessionMessages } from '#editor-ui/hooks/useEditorFileSession.ts';
import type { RedactMessages } from '../messages.ts';

/**
 * The shared file session's announcements, in Redact's words. `offlineNotReady` is the
 * shell's line, the same one the island shows on screen when a load fails offline.
 */
export function redactSessionMessages(t: RedactMessages, offlineNotReady: string): EditorSessionMessages {
  return {
    invalidPdf: t.invalidPdf,
    invalidImage: t.invalidImage,
    pictureLoadedTemplate: t.pictureLoadedTemplate,
    needsPassword: t.needsPassword,
    ownerRestricted: t.ownerRestricted,
    load: {
      timeout: t.pdfLoadTimeout,
      timeoutRestored: t.pdfLoadTimeoutRestored,
      loadFailed: t.pdfLoadFailed,
      restoredTemplate: t.pdfRestoredTemplate,
      loadedTemplate: t.pdfLoadedTemplate,
      offlineNotReady,
    },
  };
}
