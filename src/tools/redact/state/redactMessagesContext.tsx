/**
 * The message tables a Redact island renders with: its own (RedactMessages), the editor
 * chrome's (SignMessages, shared with Sign) and the shell's (ShellMessages). PdfRedactTool provides the merged tables; the
 * defaults are English so a component rendered alone still reads.
 */
import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import type { SignMessages } from '#editor/registry/messages.ts';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { englishShellMessages, type ShellMessages } from '#shell/shellMessages.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';

const RedactMessagesContext = createContext<RedactMessages>(englishRedactMessages);
const RedactEditorMessagesContext = createContext<SignMessages>(englishSignMessages);
const RedactShellMessagesContext = createContext<ShellMessages>(englishShellMessages);

export function RedactMessagesProvider({ messages, editorMessages, shellMessages = englishShellMessages, children }: {
  messages: RedactMessages;
  editorMessages: SignMessages;
  shellMessages?: ShellMessages;
  children: ComponentChildren;
}) {
  return (
    <RedactMessagesContext.Provider value={messages}>
      <RedactEditorMessagesContext.Provider value={editorMessages}>
        <RedactShellMessagesContext.Provider value={shellMessages}>{children}</RedactShellMessagesContext.Provider>
      </RedactEditorMessagesContext.Provider>
    </RedactMessagesContext.Provider>
  );
}

export function useRedactMessages(): RedactMessages {
  return useContext(RedactMessagesContext);
}

export function useRedactEditorMessages(): SignMessages {
  return useContext(RedactEditorMessagesContext);
}

export function useRedactShellMessages(): ShellMessages {
  return useContext(RedactShellMessagesContext);
}
