/** The words of the question to someone about to leave (leaving.ts), and of the toolbar's Feedback. */
import type { LeavingAnswer } from './leaving.ts';

export interface LeavingMessages {
  title: string;
  lead: string;
  answers: Record<LeavingAnswer, string>;
  /** Over the box for words: after "It didn't work", and from the toolbar's Feedback. */
  wentWrong: string;
  feedbackTitle: string;
  wordsLead: string;
  onlyWords: string;
  send: string;
  thanks: string;
  unclear: string;
  failed: string;
  feedback: string;
  feedbackHint: string;
}

export const englishLeavingMessages: LeavingMessages = {
  title: 'How did it go?',
  lead: 'One tap, anonymous. It helps me improve.',
  answers: { looking: 'Just looking around', did_not_work: "It didn't work", need_else: 'I need something else', later: "I'll finish later", got_it: 'I got what I needed' },
  wentWrong: 'What went wrong?',
  feedbackTitle: 'What could be better?',
  wordsLead: 'A few words are enough.',
  onlyWords: 'Only your words are sent, nothing from your file.',
  send: 'Send',
  thanks: 'Thank you, that helps.',
  unclear: 'A few more words, please.',
  failed: "That didn't go out. Try again once you are online.",
  feedback: 'Feedback',
  feedbackHint: 'Tell me what could be better',
};
