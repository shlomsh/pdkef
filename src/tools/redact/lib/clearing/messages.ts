import type { LeaveReason } from '../../components/WhyLeave.tsx';

/** Clear, and the "Did you know?" card. */
export interface ClearingMessages {
  /** Taking the open file out of this browser. */
  clearFile: {
    button: string;
    title: string;
    question: string;
    /** `{name}` is the file. */
    body: string;
    /** Added when a saved Merge holds the file too: it goes, with the other files in it. */
    inList: string;
    confirm: string;
    failed: string;
  };
  /** The card after everything was undone, or the file was cleared. */
  didYouKnow: {
    label: string;
    /** `succeeded`: they got a file out of PDkef before, so they may have shared it or put it on Drive themselves. */
    undone: Record<'never' | 'succeeded', { title: string; body: string }>;
    allClear: string;
    clearedTitle: string;
    clearedBody: Record<'never' | 'succeeded', string>;
    learnMore: string;
    close: string;
    /** Asked of someone who never got a file: ready answers, one tap, then `more` asks about that answer. */
    why: { question: string; early: string; reasons: Record<LeaveReason, string>; thanks: string; more: Record<LeaveReason, string> };
  };
}

export const englishClearingMessages: ClearingMessages = {
  clearFile: {
    button: 'Clear', title: 'Clear this file from this browser', question: 'Clear this file?',
    body: '{name} and your work on it will be gone from this browser. Copies you downloaded are not touched.',
    inList: 'It is also in a Merge you saved here, and that Merge will go too.',
    confirm: 'Clear', failed: "That didn't work. Please try again.",
  },
  didYouKnow: {
    label: 'Did you know?',
    undone: {
      never: { title: 'Your file was never sent anywhere', body: 'Not to a server, not to us, not to anyone. Turn off your Wi-Fi and Redact still works.' },
      succeeded: { title: 'We never saw your file', body: 'It was never sent to our servers. Turn off your Wi-Fi and Redact still works. The code is open, so anyone can check.' },
    },
    allClear: 'All clear',
    clearedTitle: 'This file is gone from this browser',
    clearedBody: {
      never: 'And it was never sent anywhere: not to a server, not to us, not to anyone.',
      succeeded: 'We never saw it, and it was never sent to our servers. Copies you saved or shared are still yours.',
    },
    learnMore: 'Learn more', close: 'Close',
    why: {
      question: 'What did you need?', early: "We're early and learning.",
      reasons: { privacy: "Proof it's private", find: 'Easier to find things', easier: 'Easier to mark', result: 'A cleaner result', another_job: 'To edit, sign, merge', trying: 'Just trying it out', other: 'Something else' },
      thanks: 'Thank you, that helps.', more: { privacy: 'What would convince you?', find: 'What were you looking for?', easier: 'What was hard to mark?', result: 'How should it look?', another_job: 'What did you need to do?', trying: 'What would bring you back?', other: 'What was it?' },
    },
  },
};
