import type { DocumentationLocaleId } from '../i18n/documentationLocales';

/**
 * LOC-09: the home page's launcher tile (src/site-lib/FileDropzone.tsx) had
 * no i18n hooks at all - every string was a hardcoded literal, and it took no
 * `messages` prop. Additive and backward compatible: the component defaults
 * to `englishFileDropzoneMessages` when no prop is passed, so every existing
 * caller (the two `<FileDropzone>` instances on the English home page) is
 * unaffected.
 *
 * MEM-03: the "Open this instead?" confirmation this catalogue used to carry
 * (`confirmHandoffTitle`/`confirmHandoffConfirm`/`confirmHandoffBody`,
 * `cancelLabel`/`closeLabel`) is gone. Once a recent file's work lives on its
 * own entry (draftStore.js), opening a different one from the home page
 * overwrites nothing, so there is nothing left to warn about - see
 * FileDropzone.tsx's `handOff`/`openRecent`.
 */
export interface FileDropzoneMessages {
  handoffFailed: string;
  sampleLoadFailed: string;
  opening: string;
  chooseFiles: string;
  orDropThenPick: string;
  /** The closing launcher's resting line: no toolbar sits below it. */
  orDropThem: string;
  /** The first launcher's resting line on touch, where nothing can be dropped. */
  thenPick: string;
  /** SITE-42: the tile while one file waits for a tool in the toolbar. */
  pickAToolBelow: string;
  change: string;
  /** '{count}' placeholder. */
  fileCount: string;
  /** '{tool}' is the toolbar link's own (localized) label. */
  openingTool: string;
  /** '{names}' placeholder, comma-separated. */
  leftOut: string;
  unsupportedFiles: string;
  /** '{tool}' is filled from the `toolDisplayName` prop, so the destination
   * tool's name is never hardcoded to English ("Sign & Fill") - docs/
   * home-page-localization-plan.md, section 2 row 21. */
  practiceDocumentCaption: string;
  /** The first-screen link to the Drive app. */
  openFromDrive: string;
  /** What stands in the link's place on iPhone and iPad. */
  driveInPicker: string;
}

export const englishFileDropzoneMessages: FileDropzoneMessages = {
  handoffFailed: 'PDkef could not save this file on your device. Please try again.',
  sampleLoadFailed: 'The sample could not be loaded. Please try again or choose your own PDF.',
  opening: 'Opening…',
  chooseFiles: 'Choose files',
  orDropThenPick: 'or drop them here, then pick a tool below',
  orDropThem: 'or drop them here',
  thenPick: 'then pick a tool below',
  pickAToolBelow: 'Now pick a tool below',
  change: 'Change',
  fileCount: '{count} files',
  openingTool: 'Opening {tool}…',
  leftOut: 'Left out: {names}',
  unsupportedFiles: 'Choose PDFs, or JPEG and PNG photos.',
  practiceDocumentCaption: 'Practice document · opens in {tool}',
  openFromDrive: 'Open from Google Drive',
  driveInPicker: 'Google Drive? Choose files, then Browse',
};

// LOC-09's launcher strings, drafted with src/content/localized-home/he.yaml and
// reviewed with it: Shlomi's read-through of the rendered /he/ page, 2026-10-22
// (LOC-18).
const hebrewFileDropzoneMessages: FileDropzoneMessages = {
  handoffFailed: 'לא הצלחנו לשמור את הקובץ הזה במכשיר שלכם. נסו שוב.',
  sampleLoadFailed: 'לא הצלחנו לטעון את קובץ הדוגמה. נסו שוב או בחרו קובץ PDF משלכם.',
  opening: 'פותחים…',
  chooseFiles: 'בחירת קבצים',
  orDropThenPick: 'או גררו לכאן, ואז בחרו כלי למטה',
  orDropThem: 'או גררו לכאן',
  thenPick: 'ואז בחרו כלי למטה',
  pickAToolBelow: 'עכשיו בחרו כלי למטה',
  change: 'החלפה',
  fileCount: '{count} קבצים',
  openingTool: 'פותחים את {tool}…',
  leftOut: 'לא נכללו: {names}',
  unsupportedFiles: 'בחרו קבצי PDF, או תמונות JPEG ו-PNG.',
  practiceDocumentCaption: 'מסמך לתרגול · נפתח בכלי {tool}',
  openFromDrive: 'פתיחה מ-Google Drive',
  driveInPicker: 'ב-Google Drive? בחרו קבצים ואז „עיון”',
};

// LOC-20: Indonesian, glossary from LOC-19 (file, Unduh, Pilih file, seret, perangkat).
const indonesianFileDropzoneMessages: FileDropzoneMessages = {
  handoffFailed: 'PDkef tidak dapat menyimpan file ini di perangkat Anda. Silakan coba lagi.',
  sampleLoadFailed: 'Contoh tidak dapat dimuat. Silakan coba lagi atau pilih PDF Anda sendiri.',
  opening: 'Membuka…',
  chooseFiles: 'Pilih file',
  orDropThenPick: 'atau seret ke sini, lalu pilih alat di bawah',
  orDropThem: 'atau seret ke sini',
  thenPick: 'lalu pilih alat di bawah',
  pickAToolBelow: 'Sekarang pilih alat di bawah',
  change: 'Ganti',
  fileCount: '{count} file',
  openingTool: 'Membuka {tool}…',
  leftOut: 'Tidak disertakan: {names}',
  unsupportedFiles: 'Pilih PDF, atau foto JPEG dan PNG.',
  practiceDocumentCaption: 'Dokumen latihan · dibuka di {tool}',
  openFromDrive: 'Buka dari Google Drive',
  driveInPicker: 'Di Google Drive? Pilih file, lalu Telusuri',
};

const fileDropzoneMessages: Partial<Record<DocumentationLocaleId, FileDropzoneMessages>> = {
  en: englishFileDropzoneMessages,
  he: hebrewFileDropzoneMessages,
  id: indonesianFileDropzoneMessages,
};

export function getFileDropzoneMessages(locale: DocumentationLocaleId): FileDropzoneMessages {
  return fileDropzoneMessages[locale] ?? englishFileDropzoneMessages;
}
