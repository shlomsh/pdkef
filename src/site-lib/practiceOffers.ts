import type { PracticeOffer } from '#shell/practice/PracticeButton.tsx';
import { PRACTICE_DOCUMENTS } from './sampleDocument';

/**
 * What each English tool page lets a person try it on. A tool here has the quiet first screen
 * (ToolStage.astro): `heroLineOf` in the hero, where the whole subhead opens How it works instead, and the
 * offer on its empty sheet, which the page passes to its island as `practice`. The files are in English or show
 * English pages, so the other editions keep the earlier first screen.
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

/** The words the subhead opens with keep their place in the hero, so what a page is found for is still said first. */
export function heroLineOf({ slug, subhead }: { slug: string; subhead: string }): string | undefined {
  const row = practiceOffers[slug];
  return row && (row.line ?? `${subhead.split('. ')[0]}. ${row.stays}`);
}
