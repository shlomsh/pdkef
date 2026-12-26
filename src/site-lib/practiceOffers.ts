import type { PracticeOffer } from '#shell/practice/PracticeButton.tsx';
import { PRACTICE_DOCUMENTS } from './sampleDocument';

/**
 * What each tool page lets a person try it on. A tool here has the quiet first screen
 * (ToolStage.astro): `heroLineOf` in the hero, where the whole subhead opens How it works instead, and the
 * offer on its empty sheet, which the page passes to its island as `practice`. The files are in English on every
 * edition; the words around them are the edition's own (`localizedWords` below).
 */
interface ToolOffer {
  /** What the hero says after the first sentence of the subhead. */
  stays: string;
  /** Redact's own hero line: its frozen intro (SEO-51) opens How it works whole. */
  line?: string;
  practice: PracticeOffer;
}

const pdf = (fileName: string, href: string) => ({ fileName, href, type: 'application/pdf' });
const jpg = (fileName: string, href: string) => ({ fileName, href, type: 'image/jpeg' });

const LETTER = pdf(PRACTICE_DOCUMENTS.redact.fileName, PRACTICE_DOCUMENTS.redact.href);
const FORM = pdf(PRACTICE_DOCUMENTS.sign.fileName, PRACTICE_DOCUMENTS.sign.href);
const PAPER = pdf('PDkef practice paper.pdf', '/images/paper-reader-guide/practice-paper.pdf');
/** Six pages, a picture on five of them: pages to tell apart, and enough weight to squeeze. */
const BOOKLET = pdf('PDkef practice booklet.pdf', '/images/practice/booklet.pdf');
const VIEWS = ['morning', 'noon', 'evening'].map((view) => jpg(`PDkef practice ${view}.jpg`, `/images/practice/${view}.jpg`));
const LARGE_VIEW = jpg('PDkef practice picture.jpg', '/images/practice/evening-large.jpg');
/** The scan guide's photo of a made-up library form, taken at an angle. */
const PAGE_PHOTO = jpg('PDkef practice page.jpg', '/images/scan-guide/photo.jpg');

function offer(stays: string, drop: string, what: string, ...files: PracticeOffer['files']): ToolOffer {
  return {
    stays,
    practice: {
      files,
      action: `Try it on ${what}`,
      failed: `${files.length > 1 ? "The practice files didn't" : "The practice file didn't"} load. Try again, or choose your own.`,
      drop,
      dropNote: 'Anywhere on the page works.',
    },
  };
}

const FILE_STAYS = 'Your file stays on your device.';
const FILES_STAY = 'Your files stay on your device.';
const BOOKLET_PAGES = offer(FILE_STAYS, 'Drop a PDF here', 'these pages', BOOKLET);

export const practiceOffers: Record<string, ToolOffer> = {
  merge: offer(FILES_STAY, 'Drop PDFs or photos here', 'these files', LETTER, FORM),
  split: BOOKLET_PAGES,
  'extract-pdf-pages': BOOKLET_PAGES,
  'organize-pdf': BOOKLET_PAGES,
  'rotate-pdf': BOOKLET_PAGES,
  'remove-pages': BOOKLET_PAGES,
  'add-page-numbers-to-pdf': BOOKLET_PAGES,
  'pdf-to-image': BOOKLET_PAGES,
  compress: offer(FILE_STAYS, 'Drop a PDF or picture here', 'this PDF', BOOKLET),
  'compress-image': offer('Your photo stays on your device.', 'Drop photos here', 'this picture', LARGE_VIEW),
  'image-to-pdf': offer('Your images stay on your device.', 'Drop images here', 'these pictures', ...VIEWS),
  'scan-to-pdf': offer(FILES_STAY, 'Drop photos or a PDF here', 'this page', PAGE_PHOTO),
  sign: offer('Your document stays on your device.', 'Drop a PDF here', 'this form', FORM),
  'highlight-pdf': offer(FILE_STAYS, 'Drop a PDF here', 'this paper', PAPER),
  unlock: offer(FILE_STAYS, 'Drop a PDF here', 'this letter', LETTER),
  redact: { ...offer(FILE_STAYS, 'Drop a PDF or picture here', 'this letter', LETTER), line: `Cover what is private. ${FILE_STAYS}` },
};

interface OfferWords {
  stays: string;
  action: string;
  drop: string;
}

const HE_STAYS = 'הקובץ נשאר אצלכם במכשיר.';
const ID_STAYS = 'File Anda tetap di perangkat Anda.';

/** The other editions' words for the same files. A new edition of a tool needs its row here (practiceOffers.test.ts). */
const localizedWords: Record<string, { failed: string; failedMany: string; dropNote: string; tools: Record<string, OfferWords> }> = {
  he: {
    failed: 'קובץ התרגול לא נטען. נסו שוב, או בחרו קובץ משלכם.',
    failedMany: 'קובצי התרגול לא נטענו. נסו שוב, או בחרו קבצים משלכם.',
    dropNote: 'אפשר לשחרר בכל מקום בדף.',
    tools: {
      merge: { stays: 'הקבצים נשארים אצלכם במכשיר.', action: 'נסו על הקבצים האלה', drop: 'גררו לכאן קבצי PDF או תמונות' },
      split: { stays: HE_STAYS, action: 'נסו על העמודים האלה', drop: 'גררו לכאן קובץ PDF' },
      'pdf-to-image': { stays: HE_STAYS, action: 'נסו על העמודים האלה', drop: 'גררו לכאן קובץ PDF' },
      compress: { stays: HE_STAYS, action: 'נסו על ה-PDF הזה', drop: 'גררו לכאן PDF או תמונה' },
      'image-to-pdf': { stays: 'התמונות נשארות אצלכם במכשיר.', action: 'נסו על התמונות האלה', drop: 'גררו לכאן תמונות' },
      redact: { stays: HE_STAYS, action: 'נסו על המכתב הזה', drop: 'גררו לכאן PDF או תמונה' },
      'highlight-pdf': { stays: HE_STAYS, action: 'נסו על המאמר הזה', drop: 'גררו לכאן קובץ PDF' },
      unlock: { stays: HE_STAYS, action: 'נסו על המכתב הזה', drop: 'גררו לכאן קובץ PDF' },
      sign: { stays: 'המסמך נשאר אצלכם במכשיר.', action: 'נסו על הטופס הזה', drop: 'גררו לכאן קובץ PDF' },
    },
  },
  id: {
    failed: 'File latihan gagal dimuat. Coba lagi, atau pilih file Anda sendiri.',
    failedMany: 'File latihan gagal dimuat. Coba lagi, atau pilih file Anda sendiri.',
    dropNote: 'Bisa dilepas di mana saja di halaman ini.',
    tools: {
      compress: { stays: ID_STAYS, action: 'Coba dengan PDF ini', drop: 'Letakkan PDF atau gambar di sini' },
      sign: { stays: 'Dokumen Anda tetap ada di perangkat Anda.', action: 'Coba dengan formulir ini', drop: 'Letakkan PDF di sini' },
      redact: { stays: ID_STAYS, action: 'Coba dengan surat ini', drop: 'Letakkan PDF atau gambar di sini' },
    },
  },
};

/** One edition's offer, or undefined where that edition has no words for it: it then keeps the earlier first screen. */
export function offerFor(slug: string, locale = 'en'): ToolOffer | undefined {
  const english = practiceOffers[slug];
  if (locale === 'en' || !english) return english;
  const edition = localizedWords[locale];
  const words = edition?.tools[slug];
  if (!words) return undefined;
  const { files } = english.practice;
  return {
    stays: words.stays,
    practice: { files, action: words.action, drop: words.drop, dropNote: edition.dropNote, failed: files.length > 1 ? edition.failedMany : edition.failed },
  };
}

const letterAlt: Record<string, string> = {
  en: 'A practice letter with its private details covered.',
  he: 'מכתב לתרגול שהפרטים הפרטיים בו מכוסים.',
  id: 'Surat latihan dengan data pribadi yang sudah ditutupi.',
};

/** The picture Redact's sheet draws of its practice letter. */
export function letterPictureFor(locale = 'en'): { picture: string; alt: string } {
  const alt = letterAlt[locale];
  if (!alt) throw new Error(`The practice letter has no description in ${locale}: add one to letterAlt`);
  return { picture: '/images/redaction-guide/hero-letter.svg', alt };
}

/** The words the subhead opens with keep their place in the hero, so what a page is found for is still said first. */
export function heroLineOf({ slug, subhead }: { slug: string; subhead: string }, locale = 'en'): string | undefined {
  const row = offerFor(slug, locale);
  return row && (row.line ?? `${subhead.split('. ')[0]}. ${row.stays}`);
}
