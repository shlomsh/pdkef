/**
 * The message tables a Highlight island renders with: its own (HighlightMessages), the editor
 * chrome's (SignMessages, shared with Sign) and the shell's (ShellMessages). PdfHighlightTool provides the merged tables; the
 * defaults are English so a component rendered alone still reads.
 */
import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import type { SignMessages } from '#editor/registry/messages.ts';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { englishShellMessages, type ShellMessages } from '#shell/shellMessages.ts';
import { englishHighlightMessages, type HighlightMessages } from '../messages.ts';

const HighlightMessagesContext = createContext<HighlightMessages>(englishHighlightMessages);
const HighlightEditorMessagesContext = createContext<SignMessages>(englishSignMessages);
const HighlightShellMessagesContext = createContext<ShellMessages>(englishShellMessages);

export function HighlightMessagesProvider({ messages, editorMessages, shellMessages = englishShellMessages, children }: {
  messages: HighlightMessages;
  editorMessages: SignMessages;
  shellMessages?: ShellMessages;
  children: ComponentChildren;
}) {
  return (
    <HighlightMessagesContext.Provider value={messages}>
      <HighlightEditorMessagesContext.Provider value={editorMessages}>
        <HighlightShellMessagesContext.Provider value={shellMessages}>{children}</HighlightShellMessagesContext.Provider>
      </HighlightEditorMessagesContext.Provider>
    </HighlightMessagesContext.Provider>
  );
}

export function useHighlightMessages(): HighlightMessages {
  return useContext(HighlightMessagesContext);
}

export function useHighlightEditorMessages(): SignMessages {
  return useContext(HighlightEditorMessagesContext);
}

export function useHighlightShellMessages(): ShellMessages {
  return useContext(HighlightShellMessagesContext);
}
