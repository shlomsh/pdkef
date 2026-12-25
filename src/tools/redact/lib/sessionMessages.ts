import type { EditorSessionMessages } from '#editor-ui/hooks/useEditorFileSession.ts';
import type { RedactMessages } from '../messages.ts';
import { editorLoadLines, type EditorLoadLines } from '#shell/shellMessages.ts';

/**
 * The shared file session's announcements, in Redact's words. `shellLines` are the shell's, the same ones the island
 * shows on screen when a load fails offline, its reader did not load, or memory ran out.
 */
export function redactSessionMessages(t: RedactMessages, shellLines: EditorLoadLines): EditorSessionMessages {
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
      ...editorLoadLines(shellLines),
    },
  };
}
