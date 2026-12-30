import { documentationPath, type DocumentationLocaleId } from './documentationLocales';

/** The feedback page's own words (PDK-299); the form on it is `src/shell/feedback/feedbackMessages.ts`. */
interface FeedbackPageMessages {
  title: string;
  description: string;
  h1: string;
  /** In place of the form's words for a problem: on this page nothing has happened yet for the details to tell. */
  problem: { lead: string; label: string };
}

export const feedbackPageMessages = {
  en: {
    title: 'Tell the team - PDkef',
    description: 'Tell the PDkef team what went wrong or what you would like to see. Private, with no account.',
    h1: 'Tell the team',
    problem: { lead: "We're sorry, that's frustrating. Tell us what happened, and we'll look into it.", label: 'What happened, and in which tool?' },
  },
  he: {
    title: 'לספר לצוות - PDkef',
    description: 'ספרו לצוות של PDkef מה לא עבד או מה הייתם רוצים לראות. פרטי, בלי חשבון.',
    h1: 'ספרו לצוות',
    problem: { lead: 'אנחנו מצטערים, זה מתסכל. ספרו לנו מה קרה, ונבדוק את זה.', label: 'מה קרה, ובאיזה כלי?' },
  },
  id: {
    title: 'Beri tahu tim - PDkef',
    description: 'Beri tahu tim PDkef apa yang tidak berfungsi atau apa yang ingin Anda lihat. Pribadi, tanpa akun.',
    h1: 'Beri tahu tim',
    problem: { lead: 'Kami minta maaf, ini pasti menjengkelkan. Ceritakan apa yang terjadi, dan kami akan memeriksanya.', label: 'Apa yang terjadi, dan di alat mana?' },
  },
} satisfies Partial<Record<DocumentationLocaleId, FeedbackPageMessages>>;

export type FeedbackPageLocale = keyof typeof feedbackPageMessages;
export const FEEDBACK_PAGE_LOCALES = Object.keys(feedbackPageMessages) as FeedbackPageLocale[];

/** Where "Report a bug" goes from a page in this language: its own edition, or the English one. */
export const feedbackPath = (locale: string): string =>
  documentationPath('feedback', FEEDBACK_PAGE_LOCALES.find((id) => id === locale) ?? 'en');
