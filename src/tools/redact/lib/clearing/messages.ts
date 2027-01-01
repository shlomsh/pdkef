import type { LeaveReason } from '../../components/WhyLeave.tsx';

/** "Done with this file", and the "Did you know?" card. */
export interface ClearingMessages {
  /** Taking the open file out. "From Redact", not "from this browser": Sign and Highlight can keep a copy of their own (Shlomi, 2026-12-31). */
  clearFile: {
    button: string;
    /** Follows `button` where the toolbar has room; the two are the button's whole name. */
    buttonMore: string;
    question: string;
    /** `{name}` is the file. True of both answers. */
    body: string;
    justClear: string;
    another: string;
    failed: string;
  };
  /** The card after everything was undone, or the file was cleared. */
  didYouKnow: {
    /** `succeeded`: they got a file out of PDkef before, so they may have shared it or put it on Drive themselves. */
    undone: Record<'never' | 'succeeded', { title: string; body: string }>;
    clearedTitle: string;
    clearedBody: Record<'never' | 'succeeded', string>;
    learnMore: string;
    close: string;
    /** Asked of someone who never got a file: ready answers and a box for `words`; `more` asks in it about the answer chosen last. */
    why: { question: string; early: string; reasons: Record<LeaveReason, string>; words: string; thanks: string; more: Record<LeaveReason, string> };
  };
}

export const englishClearingMessages: ClearingMessages = {
  clearFile: {
    button: 'Done', buttonMore: ' with this file', question: 'Done with this file?',
    body: '{name} and your work on it will be gone from Redact. Copies you downloaded are not touched.',
    justClear: 'Just clear it', another: 'Open another file', failed: "That didn't work. Please try again.",
  },
  didYouKnow: {
    undone: {
      never: { title: 'Your file was never sent anywhere', body: 'Turn off your Wi-Fi, and Redact still works.' },
      succeeded: { title: 'We never saw your file', body: 'It was never sent to our servers. The code is open, so anyone can check.' },
    },
    clearedTitle: 'Cleared from Redact',
    clearedBody: {
      never: 'And it was never sent anywhere.',
      succeeded: 'It never reached our servers. Copies you saved or shared are still yours.',
    },
    learnMore: 'Learn more', close: 'Close',
    why: {
      question: "We'd love to hear from you.", early: "We're early and learning.",
      reasons: { looking: "I'm just looking", got_it: 'I got what I needed', privacy: "Unclear if it's private", not_easy: 'Not easy enough', look: 'Not the look I wanted', other_tool: 'Need another tool' },
      words: 'Anything else? A few words help.', thanks: 'Thank you, that helps.',
      more: { looking: 'What would bring you back?', got_it: 'What did it help you with?', privacy: 'What would make it clearer?', not_easy: 'What would make it easier?', look: 'How should it look?', other_tool: 'What did you need to do?' },
    },
  },
};
