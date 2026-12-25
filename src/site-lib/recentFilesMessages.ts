import type { DocumentationLocaleId } from '../i18n/documentationLocales';

/** RecentFiles.tsx's own strings. Rendered only by FileDropzone
 * (src/site-lib/FileDropzone.tsx:132), so it is passed through from
 * there rather than resolved independently. `Intl.RelativeTimeFormat`'s
 * "N minutes ago"-style phrases already resolve against the *browser's* own
 * locale, independent of the page's content locale - deliberately left
 * alone (docs/home-page-localization-plan.md, section 2 row 8) - only the
 * "just now" fallback below 60 seconds is a literal string this catalogue
 * owns. */
export interface RecentFilesMessages {
  heading: string;
  /** '{name}' placeholder. */
  openSampleAriaLabel: string;
  /** '{name}' placeholder. */
  openRecentAriaLabel: string;
  justNow: string;
  /** MERGE-13: the page count on a saved Merge draft's card. */
  pageCountOne: string;
  pageCountOther: string;
  /** MEM-11 Part B: replaces the relative "saved N ago" line when this
   * entry is within EXPIRY_WARNING_DAYS of the 28-day age limit. */
  expiresInDaysOne: string;
  expiresInDaysOther: string; // '{count}' placeholder
  oldestKeptFile: string; // '{count}' placeholder
  /** MEM-30: removing a recent file. '{name}' placeholder in the first and removeBody. */
  removeAriaLabel: string;
  removeTitle: string;
  removeBody: string;
  removeConfirm: string;
  cancel: string;
  closeDialog: string;
  removeFailed: string;
  /** A localized home page's own names for its tools, keyed by slug, so the
   * tile under a file matches the dock (HomePageLayout.astro). Absent on
   * English and on tool pages, which fall back to the registry's gridTitle. */
  toolTitles?: Record<string, string>;
}

export const englishRecentFilesMessages: RecentFilesMessages = {
  heading: 'Recent files',
  openSampleAriaLabel: 'Open bundled sample PDF, {name}',
  openRecentAriaLabel: 'Open recent file, {name}',
  justNow: 'just now',
  pageCountOne: '1 page',
  pageCountOther: '{count} pages',
  expiresInDaysOne: 'Expires in 1 day',
  expiresInDaysOther: 'Expires in {count} days',
  oldestKeptFile: 'Oldest of {count} files',
  removeAriaLabel: 'Remove {name} from recent files',
  removeTitle: 'Remove this file?',
  removeBody: '{name} and any work on it will be gone from this device.',
  removeConfirm: 'Remove',
  cancel: 'Cancel',
  closeDialog: 'Close dialog',
  removeFailed: "That didn't work. Please try again.",
};

// LOC-09: reviewed with hebrewFileDropzoneMessages above (LOC-18, 2026-10-22).
const hebrewRecentFilesMessages: RecentFilesMessages = {
  heading: 'קבצים אחרונים',
  openSampleAriaLabel: 'פתיחת קובץ הדוגמה, {name}',
  openRecentAriaLabel: 'פתיחת קובץ אחרון, {name}',
  justNow: 'הרגע',
  pageCountOne: 'עמוד אחד',
  pageCountOther: '{count} עמודים',
  expiresInDaysOne: 'פג תוקף מחר',
  expiresInDaysOther: 'פג תוקף בעוד {count} ימים',
  oldestKeptFile: 'הישן מבין {count} קבצים',
  removeAriaLabel: 'הסרת {name} מהקבצים האחרונים',
  removeTitle: 'להסיר את הקובץ?',
  removeBody: '{name} וכל מה שעשיתם עליו יימחקו מהמכשיר הזה.',
  removeConfirm: 'הסרה',
  cancel: 'ביטול',
  closeDialog: 'סגירת החלון',
  removeFailed: 'זה לא הצליח. אפשר לנסות שוב.',
};

// LOC-20: Indonesian, reviewed with indonesianFileDropzoneMessages.
const indonesianRecentFilesMessages: RecentFilesMessages = {
  heading: 'File terbaru',
  openSampleAriaLabel: 'Buka contoh PDF bawaan, {name}',
  openRecentAriaLabel: 'Buka file terbaru, {name}',
  justNow: 'baru saja',
  pageCountOne: '1 halaman',
  pageCountOther: '{count} halaman',
  expiresInDaysOne: 'Berakhir dalam 1 hari',
  expiresInDaysOther: 'Berakhir dalam {count} hari',
  oldestKeptFile: 'Terlama dari {count} file',
  removeAriaLabel: 'Hapus {name} dari file terbaru',
  removeTitle: 'Hapus file ini?',
  removeBody: '{name} dan semua pekerjaan di dalamnya akan hilang dari perangkat ini.',
  removeConfirm: 'Hapus',
  cancel: 'Batal',
  closeDialog: 'Tutup dialog',
  removeFailed: 'Itu tidak berhasil. Silakan coba lagi.',
};

const recentFilesMessages: Partial<Record<DocumentationLocaleId, RecentFilesMessages>> = {
  en: englishRecentFilesMessages,
  he: hebrewRecentFilesMessages,
  id: indonesianRecentFilesMessages,
};

export function getRecentFilesMessages(locale: DocumentationLocaleId): RecentFilesMessages {
  return recentFilesMessages[locale] ?? englishRecentFilesMessages;
}
