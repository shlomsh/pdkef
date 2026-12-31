import type { LeaveReason } from '../../components/WhyLeave.tsx';

/** Clear, and the "Did you know?" card. */
export interface ClearingMessages {
  /** Taking the open file out. "From Redact", not "from this browser": Sign and Highlight can keep a copy of their own (Shlomi, 2026-12-31). */
  clearFile: {
    button: string;
    title: string;
    question: string;
    /** `{name}` is the file. */
    body: string;
    confirm: string;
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
    button: 'Clear', title: 'Clear this file from Redact', question: 'Clear this file?',
    body: '{name} and your work on it will be gone from Redact. Copies you downloaded are not touched.',
    confirm: 'Clear', failed: "That didn't work. Please try again.",
  },
  didYouKnow: {
    undone: {
      never: { title: 'Your file was never sent anywhere', body: 'Turn off your Wi-Fi, and Redact still works.' },
      succeeded: { title: 'We never saw your file', body: 'It was never sent to our servers. The code is open, so anyone can check.' },
    },
    clearedTitle: 'This file is gone from Redact',
    clearedBody: {
      never: 'And it was never sent anywhere.',
      succeeded: 'It never reached our servers. Copies you saved or shared are still yours.',
    },
    learnMore: 'Learn more', close: 'Close',
    why: {
      question: 'What would have helped you?', early: "We're early and learning.",
      reasons: { privacy: "Proof it's private", find: 'Easier to find things', easier: 'Easier to mark', result: 'A cleaner result', another_job: 'To edit, sign, merge', trying: 'Just trying it out' },
      words: 'Anything else? A few words help.', thanks: 'Thank you, that helps.', more: { privacy: 'What would convince you?', find: 'What were you looking for?', easier: 'What was hard to mark?', result: 'How should it look?', another_job: 'What did you need to do?', trying: 'What would bring you back?' },
    },
  },
};
