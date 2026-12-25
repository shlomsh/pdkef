import type { DocumentationLocaleId } from '../../i18n/documentationLocales';

/**
 * The Image to PDF island's strings. English is the source of truth and is
 * byte for byte what PdfImageToPdfTool.tsx rendered before it took a catalogue.
 * File names are the person's own and are never translated. JPG and PNG stay
 * Latin on every locale.
 */
export interface ImageToPdfMessages {
  lang: string;
  dir: 'ltr' | 'rtl';
  dropHere: string;
  addImages: string;
  /** '{name}' is the skipped file's name. */
  skippedOne: string;
  skippedMany: string;
  /** A picture in the list that is not in the PDF, because nothing could read it. '{names}' are quotedName, joined by commas. */
  unreadableOne: string;
  unreadableMany: string;
  quotedName: string;
  sortLabel: string;
  sortAriaLabel: string;
  sortCustom: string;
  sortNameAsc: string;
  sortNameDesc: string;
  sortDateAsc: string;
  sortDateDesc: string;
  fileNameLabel: string;
  pageCountOne: string;
  pageCountOther: string;
  reorderHint: string;
  /** '{name}', '{position}' and '{total}' are the file's name and place. */
  tileLabel: string;
  removeLabel: string;
  /** Total image count for the file-info bar and the clear dialog. */
  imageCountOne: string;
  imageCountOther: string;
  buildFailed: string;
  tryAgain: string;
  preparing: string;
  downloadLabel: string;
  shareLabel: string;
  /* The shared Download element and the phone bar's quiet Download. */
  downloadShort: string;
  downloadAgain: string;
  savedLabel: string;
  preparingPages: string;
  renderProgress: string;
  allSkipped: string;
  readyAnnouncement: string;
  closeStrip: string;
  handoffCompress: string;
  handoffSign: string;
  handoffFailed: string;
  /* Screen-reader announcements. */
  announceAddedOne: string;
  announceAddedMany: string;
  announceRemoved: string;
  announceCleared: string;
  announceMoved: string;
  announceReordered: string;
  announcePreparing: string;
  announceReady: string;
  announceUpdating: string;
  announceShared: string;
  announceShareCanceled: string;
  announceShareError: string;
  /** The hand-off to Scan to PDF (English page only for now, as other Hebrew pages link English tools). */
  scanHandoff: string;
  scanHandoffFailed: string;
}

export const englishImageToPdfMessages: ImageToPdfMessages = {
  lang: 'en',
  dir: 'ltr',
  dropHere: 'Drop images here',
  addImages: 'Add images',
  skippedOne: 'Skipped \u201c{name}\u201d - not a JPG or PNG.',
  skippedMany: 'Skipped {count} files - not JPG or PNG.',
  unreadableOne: 'I couldn’t read “{name}”, so it isn’t in the PDF. It may be damaged. Try adding another copy of it.',
  unreadableMany: 'I couldn’t read {names}, so they aren’t in the PDF. They may be damaged. Try adding other copies of them.',
  quotedName: '“{name}”',
  sortLabel: 'Order',
  sortAriaLabel: 'Order images',
  sortCustom: 'Your order',
  sortNameAsc: 'Name A\u2013Z',
  sortNameDesc: 'Name Z\u2013A',
  sortDateAsc: 'Oldest first',
  sortDateDesc: 'Newest first',
  fileNameLabel: 'PDF file name',
  pageCountOne: 'page',
  pageCountOther: 'pages',
  reorderHint: 'Drag a page to reorder, or focus a page and press the arrow keys to move it.',
  tileLabel: '{name}, page {position} of {total}. Drag, or press an arrow key to move.',
  removeLabel: 'Remove {name}',
  imageCountOne: '{count} image',
  imageCountOther: '{count} images',
  buildFailed: 'A file may be damaged - remove it and try again.',
  tryAgain: 'Try again',
  preparing: 'Preparing\u2026',
  downloadLabel: 'Download',
  shareLabel: 'Share',
  downloadShort: 'Download',
  downloadAgain: 'download again',
  savedLabel: 'Saved',
  preparingPages: 'Preparing {count} pages\u2026',
  renderProgress: '{done} of {total} rendered',
  allSkipped: 'Every image is skipped',
  readyAnnouncement: 'Your PDF is ready.',
  closeStrip: 'Close',
  handoffCompress: 'Compress',
  handoffSign: 'Sign',
  handoffFailed: 'Could not hand the file over. Download it instead.',
  announceAddedOne: '{count} image added.',
  announceAddedMany: '{count} images added.',
  announceRemoved: '{name} removed.',
  announceCleared: 'Cleared. Add images to start again.',
  announceMoved: '{name} moved to position {position} of {total}.',
  announceReordered: 'Images reordered.',
  announcePreparing: 'Preparing your PDF.',
  announceReady: 'Your PDF is ready.',
  announceUpdating: 'Your PDF is updating. Try Share again in a moment.',
  announceShared: 'PDF shared successfully.',
  announceShareCanceled: 'Sharing canceled. Your PDF is still ready.',
  announceShareError: 'Could not open the share sheet. Please try again.',
  scanHandoff: 'Clean it up as a scan',
  scanHandoffFailed: 'Could not open Scan to PDF. Try again.',
};

// Pairs with he/image-to-pdf.yaml. Shlomi signed the page off on 2026-10-22 (PDK-30); reviewed again by Claude on 2026-12-25.
// Terms follow Merge's and PDF to Image's Hebrew catalogues
// for shared ideas (מיון, הורדה, שיתוף, עמודים, מכינים).
export const hebrewImageToPdfMessages: ImageToPdfMessages = {
  lang: 'he',
  dir: 'rtl',
  dropHere: 'גררו לכאן תמונות',
  addImages: 'הוספת תמונות',
  skippedOne: 'דילגנו על "{name}" - זה לא JPG או PNG.',
  skippedMany: 'דילגנו על {count} קבצים - הם לא JPG או PNG.',
  unreadableOne: 'לא הצלחנו לקרוא את "{name}", ולכן היא לא נכללת ב-PDF. ייתכן שהתמונה פגומה. נסו להוסיף עותק אחר שלה.',
  unreadableMany: 'לא הצלחנו לקרוא את {names}, ולכן הן לא נכללות ב-PDF. ייתכן שהתמונות פגומות. נסו להוסיף עותקים אחרים שלהן.',
  quotedName: '"{name}"',
  sortLabel: 'סדר',
  sortAriaLabel: 'סדר התמונות',
  sortCustom: 'הסדר שלכם',
  sortNameAsc: 'שם, א עד ת',
  sortNameDesc: 'שם, ת עד א',
  sortDateAsc: 'הישן ביותר קודם',
  sortDateDesc: 'החדש ביותר קודם',
  fileNameLabel: 'שם קובץ ה-PDF',
  pageCountOne: 'עמוד',
  pageCountOther: 'עמודים',
  reorderHint: 'גררו עמוד כדי לסדר מחדש, או התמקדו בעמוד ולחצו על מקשי החיצים כדי להזיז אותו.',
  tileLabel: '{name}, עמוד {position} מתוך {total}. גררו, או לחצו על מקש חץ כדי להזיז.',
  removeLabel: 'הסרת {name}',
  imageCountOne: 'תמונה אחת',
  imageCountOther: '{count} תמונות',
  buildFailed: 'ייתכן שאחד הקבצים פגום. הסירו אותו ונסו שוב.',
  tryAgain: 'ניסיון חוזר',
  preparing: 'מכינים…',
  downloadLabel: 'הורדה',
  shareLabel: 'שיתוף',
  downloadShort: 'הורדה',
  downloadAgain: 'הורדה שוב',
  savedLabel: 'נשמר',
  preparingPages: 'מכינים {count} עמודים…',
  renderProgress: '{done} מתוך {total} נוצרו',
  allSkipped: 'כל התמונות מדולגות',
  readyAnnouncement: 'ה-PDF שלכם מוכן.',
  closeStrip: 'סגירה',
  handoffCompress: 'כיווץ',
  handoffSign: 'חתימה',
  handoffFailed: 'לא הצלחנו להעביר את הקובץ. הורידו אותו במקום.',
  announceAddedOne: 'תמונה אחת נוספה.',
  announceAddedMany: '{count} תמונות נוספו.',
  announceRemoved: '{name} הוסר.',
  announceCleared: 'הכול נוקה. הוסיפו תמונות כדי להתחיל מחדש.',
  announceMoved: '{name} הוזז למקום {position} מתוך {total}.',
  announceReordered: 'התמונות סודרו מחדש.',
  announcePreparing: 'מכינים את ה-PDF.',
  announceReady: 'ה-PDF מוכן.',
  announceUpdating: 'ה-PDF מתעדכן. נסו לשתף שוב בעוד רגע.',
  announceShared: 'ה-PDF שותף.',
  announceShareCanceled: 'השיתוף בוטל. ה-PDF עדיין מוכן.',
  announceShareError: 'לא הצלחנו לפתוח את חלון השיתוף. נסו שוב.',
  scanHandoff: 'לנקות כסריקה',
  scanHandoffFailed: 'לא הצלחנו לפתוח את כלי הסריקה ל-PDF. נסו שוב.',
};

const imageToPdfMessages: Partial<Record<DocumentationLocaleId, ImageToPdfMessages>> = {
  en: englishImageToPdfMessages,
  he: hebrewImageToPdfMessages,
};

export function getImageToPdfMessages(locale: DocumentationLocaleId): ImageToPdfMessages {
  return imageToPdfMessages[locale] ?? englishImageToPdfMessages;
}
