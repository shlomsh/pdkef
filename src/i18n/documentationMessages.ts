import type { DocumentationLocaleId } from './documentationLocales';

/**
 * Copy owned by the documentation shell, rather than by an individual guide.
 *
 * This intentionally excludes the PDF editor. Documentation may be localized,
 * while the editor and all of its control labels remain English/LTR by product
 * policy. `openSignTool` therefore calls out that destination explicitly.
 */
export interface DocumentationShellMessages {
  homeAriaLabel: string;
  onDevice: string;
  language: string;
  previewNotice: string;
  stalePreviewNotice: string;
  faqTag: string;
  faqHeading: string;
  toolFaqHeading: string;
  /** The fold over a long question list's tail. */
  moreQuestions: string;
  otherDevices: string;
  openSignTool: string;
  relatedHeading: string;
  /** The read link on a guide card in RelatedGuides' shelf. */
  guideRead: string;
  /** Before the line of further guides under the shelf. */
  guidesAlso: string;
  /** LOC-02: ToolCrossLinks' own chrome (kicker/heading/subhead) - the
   * "everything the crawler reads" list in LOC-02.md names cross-link cards
   * explicitly. The individual tool names/descriptions inside each card stay
   * English (src/data/tools.js is untouched by this ticket) since they link
   * to tool pages that are not themselves localized yet. */
  crossLinksKicker: string;
  crossLinksHeading: string;
  crossLinksSubhead: string;
  crossLinksAlso: string;
  /** ToolAboutCard's own chrome around the per-tool steps/lead. The
   * open-source paragraph is the one string here carrying markup: one
   * external `<a>` to the repo, rendered with set:html like its English
   * original, so keep it to that. */
  howItWorks: string;
  freeForEveryone: string;
  openSourceNote: string;
  socialImageAlt: string;
  builtWith: string;
  by: string;
  authorName: string;
  github: string;
  reportBug: string;
  feedbackAndIdeas: string;
  licenses: string;
  about: string;
  contact: string;
  privacy: string;
  /** Google's branding rules ask for this wherever its Drive name and logo are used. In a right-to-left
   * edition a left-to-right mark after the ™ keeps it on the name's own side. */
  googleDriveTrademark: string;
  /** LOC-02: shown on a localized tool page whose island has no reviewed
   * message catalogue yet (see LOCALIZED_TOOL_ISLANDS in localizedTools.ts) -
   * the same "editor stays English" pilot decision as Sign/Redact, stated on
   * the page rather than left for the visitor to discover mid-task. */
  toolControlsEnglishNotice: string;
  /** ToolPageLayout's app-bar trust chips. */
  starOnGithub: string;
  /** The chip says "open source", not the licence's name: it links to
   * /licenses/ for whoever wants that detail, but the word itself reads as a
   * legal condition to a non-technical visitor. */
  openSource: string;
  worksOffline: string;
  /** Suffix on a cross-link card whose target has no edition in this locale. */
  inEnglish: string;
  /** SEO-29: label before the git-derived date on a content page's header. */
  lastUpdated: string;
  /** Shown on Sign/Redact tool pages, invites the visitor to test offline. */
  airplaneModeNotice: string;
  /** OfflineProof's live line, shown only while the page is offline and a service worker controls it. */
  offlineLive: string;
  /** SEO-46/58: the visible line for PDkef's one rating, on the home and tool pages. `{average}` and `{count}` are filled with the same numbers the JSON-LD carries; the numbers are never translated. */
  /** SEO-57: the pinned notes section. `notesBy` takes `{tool}` and `{place}`. */
  notesHeading: string;
  notesIntro: string;
  notesBy: string;
  /** The fold on a long note: opens it, closes it. */
  notesMore: string;
  notesLess: string;
  /** PDK-223: the two arrows that move through the notes. */
  notesPrevious: string;
  notesNext: string;
  /** SEO-58: the rating board. `{count}` and `{countries}` are filled from the build's rating. */
  ratingBoardCount: string;
  ratingBoardInvite: string;
  /** The home page's own accessible names: the brand link when it is not a
   * back link (`homeAriaLabel` is the tool-page wording), the tool dock's
   * <nav> and the offline-install tab list. */
  homepageAriaLabel: string;
  toolDockAriaLabel: string;
  installGuidesAriaLabel: string;
  /** QUAL-15: the shared closer phrase ("on your device" in English) that
   * ToolHero.astro strokes in citron inside a tool page's subhead, when the
   * subhead contains it exactly once (see ToolHero's subheadAccent prop).
   * Optional, unlike every other field here: he/id have no reviewed closer
   * phrase yet (QUAL-14 sets Hebrew's once the Hebrew closers agree), and a
   * locale with none renders its subheads with no stroke rather than
   * erroring - the same "missing accent, unchanged render" contract
   * QUAL-13's h1Accent used. */
  heroAccent?: string;
  /** The one line above the tool card at 640px and under, where the subhead moves below the card. */
  heroPhoneLine: string;
}

export type AppBarMessages = Pick<DocumentationShellMessages, 'homeAriaLabel' | 'homepageAriaLabel' | 'onDevice'>;
export type OtherGuidesMessages = Pick<DocumentationShellMessages, 'otherDevices' | 'openSignTool'>;
export type RelatedGuidesMessages = Pick<DocumentationShellMessages, 'relatedHeading' | 'guideRead' | 'guidesAlso'>;
export type CrossLinksMessages = Pick<DocumentationShellMessages, 'crossLinksKicker' | 'crossLinksHeading' | 'crossLinksSubhead' | 'crossLinksAlso'>;
export type AboutCardMessages = Pick<DocumentationShellMessages, 'howItWorks' | 'freeForEveryone' | 'openSourceNote'>;
export type FooterMessages = Pick<
  DocumentationShellMessages,
  'builtWith' | 'by' | 'authorName' | 'github' | 'reportBug' | 'feedbackAndIdeas' | 'licenses' | 'language' | 'about' | 'contact' | 'privacy' | 'googleDriveTrademark'
>;

const englishMessages = {
  homeAriaLabel: 'PDkef home, all tools',
  onDevice: 'On-device',
  offlineLive: "You're offline right now. It still works.",
  language: 'Language',
  previewNotice: 'Preview translation for native review. This page is not indexed.',
  stalePreviewNotice: 'Preview translation needs review after its English source changed. This page is not indexed.',
  faqTag: 'Got questions?',
  faqHeading: 'Questions about these free PDF tools',
  toolFaqHeading: '{tool} questions',
  moreQuestions: '{count} more questions',
  otherDevices: 'Signing on a different device?',
  openSignTool: 'Open the Sign & Fill tool',
  relatedHeading: 'Step-by-step guides for this tool',
  guideRead: 'Read the guide',
  guidesAlso: 'Also:',
  crossLinksKicker: 'Same suite',
  crossLinksHeading: 'More free PDF tools that run in your browser',
  crossLinksSubhead: "Every one of these runs on your device, free, with nothing uploaded.",
  crossLinksAlso: 'Also:',
  howItWorks: 'How it works',
  freeForEveryone: 'Free, no signup, and your file never leaves your device',
  openSourceNote:
    'It\'s open source under the MIT license, so anyone can read the code, <a class="font-medium text-[var(--color-primary-text)]" href="https://github.com/shlomsh/pdkef" target="_blank" rel="noopener noreferrer">fork it on GitHub</a>, or share it. Simple PDF tools should be free for everyone.',
  socialImageAlt: 'PDkef - free PDF tools that run entirely in your browser.',
  builtWith: 'Built with',
  by: 'by',
  authorName: 'Shlomi Shemesh',
  github: 'GitHub',
  reportBug: 'Report a bug',
  feedbackAndIdeas: 'Feedback & ideas',
  licenses: 'Licenses',
  about: 'About',
  contact: 'Contact',
  privacy: 'Privacy',
  googleDriveTrademark: 'Google Drive™ is a trademark of Google LLC.',
  toolControlsEnglishNotice: "This tool's buttons and menus are still in English.",
  starOnGithub: 'Star us on GitHub',
  openSource: 'Open source',
  worksOffline: 'Works offline',
  inEnglish: 'in English',
  lastUpdated: 'Last updated',
  airplaneModeNotice: 'Turn on airplane mode and give it a try. It still works.',
  notesHeading: 'Free PDF tools, rated by the people who use them',
  notesIntro: 'After a download I ask how it went. This is what people said.',
  notesBy: '{tool} {place}',
  notesMore: 'Read more',
  notesLess: 'Show less',
  notesPrevious: 'Previous notes',
  notesNext: 'Next notes',
  ratingBoardCount: '{count} ratings from {countries} countries',
  ratingBoardInvite: 'Yours could go here after your next download.',
  homepageAriaLabel: 'PDkef homepage',
  toolDockAriaLabel: 'PDF tools',
  installGuidesAriaLabel: 'Device installation guides',
  heroAccent: 'on your device',
  heroPhoneLine: 'Free, private, right in your browser.',
} satisfies DocumentationShellMessages;

const hebrewMessages = {
  homeAriaLabel: 'דף הבית של PDkef, כל הכלים',
  onDevice: 'עובד מקומית',
  offlineLive: 'אין חיבור לאינטרנט כרגע, והכול עדיין עובד.',
  language: 'שפה',
  previewNotice: 'תרגום בתצוגה מקדימה לבדיקת דוברי עברית. דף זה אינו מאונדקס.',
  stalePreviewNotice: 'התרגום בתצוגה מקדימה דורש בדיקה לאחר שינוי במקור האנגלי. דף זה אינו מאונדקס.',
  faqTag: 'יש שאלות?',
  faqHeading: 'שאלות על כלי ה-PDF החינמיים האלה',
  toolFaqHeading: 'שאלות על {tool}',
  moreQuestions: 'עוד {count} שאלות',
  otherDevices: 'חותמים במכשיר אחר?',
  openSignTool: 'פתיחת כלי החתימה והמילוי (באנגלית)',
  relatedHeading: 'מדריכים צעד אחר צעד לכלי הזה',
  guideRead: 'לקריאת המדריך',
  guidesAlso: 'ועוד:',
  crossLinksKicker: 'מאותו ארגז כלים',
  crossLinksHeading: 'עוד כלי PDF חינמיים שעובדים בדפדפן',
  crossLinksSubhead: 'כל אחד מהם רץ על המכשיר שלכם, בחינם, בלי להעלות שום דבר.',
  crossLinksAlso: 'עוד כלים:',
  howItWorks: 'איך זה עובד',
  freeForEveryone: 'בחינם, בלי הרשמה, והקובץ לא יוצא מהמכשיר',
  openSourceNote:
    'הקוד פתוח ברישיון MIT, אז כל אחד יכול לקרוא אותו, <a class="font-medium text-[var(--color-primary-text)]" href="https://github.com/shlomsh/pdkef" target="_blank" rel="noopener noreferrer">לעשות לו fork ב-GitHub</a> או לשתף אותו. כלים פשוטים ל-PDF צריכים להיות חינם לכולם.',
  socialImageAlt: 'PDkef - כלים חינמיים ל-PDF שפועלים במלואם בדפדפן שלך.',
  builtWith: 'נבנה עם',
  by: 'על ידי',
  authorName: 'שלומי שמש',
  github: 'GitHub',
  reportBug: 'דיווח על תקלה',
  feedbackAndIdeas: 'משוב ורעיונות',
  licenses: 'רישיונות',
  about: 'אודות',
  contact: 'יצירת קשר',
  privacy: 'פרטיות',
  googleDriveTrademark: 'Google Drive™\u200E הוא סימן מסחרי של Google LLC.',
  toolControlsEnglishNotice: 'הכפתורים והתפריטים של הכלי עדיין באנגלית.',
  starOnGithub: 'תנו לנו כוכב',
  openSource: 'קוד פתוח',
  worksOffline: 'עובד גם בלי אינטרנט',
  inEnglish: 'באנגלית',
  lastUpdated: 'עודכן לאחרונה',
  airplaneModeNotice: 'הפעילו מצב טיסה ונסו. זה עדיין עובד.',
  heroPhoneLine: 'חינם, ללא הרשמה, ישר בדפדפן.',
  notesHeading: 'כלי PDF חינמיים, בדירוג של מי שמשתמש בהם',
  notesIntro: 'אחרי הורדה אני שואל איך היה. זה מה שאנשים ענו.',
  notesBy: '{tool} {place}',
  notesMore: 'להמשך',
  notesLess: 'פחות',
  notesPrevious: 'הפתקים הקודמים',
  notesNext: 'הפתקים הבאים',
  ratingBoardCount: '{count} דירוגים מ-{countries} מדינות',
  ratingBoardInvite: 'גם הדירוג שלך יכול להיות כאן אחרי ההורדה הבאה.',
  heroAccent: 'אצלכם במכשיר',
  homepageAriaLabel: 'דף הבית של PDkef',
  toolDockAriaLabel: 'כלי PDF',
  installGuidesAriaLabel: 'מדריכי התקנה לפי מכשיר',
} satisfies DocumentationShellMessages;

// LOC-15/LOC-19: the Indonesian shell copy. Compress and Sign have Indonesian
// islands (LOC-19); `openSignTool`/`toolControlsEnglishNotice` still describe
// the English editor for pages that link /sign/ or tools with no Indonesian island.
const indonesianMessages = {
  homeAriaLabel: 'Beranda PDkef, semua alat',
  onDevice: 'Di perangkat',
  offlineLive: 'Anda sedang offline. Alat ini tetap berfungsi.',
  language: 'Bahasa',
  previewNotice: 'Terjemahan pratinjau untuk ditinjau oleh penutur asli. Halaman ini tidak diindeks.',
  stalePreviewNotice: 'Terjemahan pratinjau perlu ditinjau ulang setelah sumber bahasa Inggrisnya berubah. Halaman ini tidak diindeks.',
  faqTag: 'Ada pertanyaan?',
  faqHeading: 'Pertanyaan tentang alat PDF gratis ini',
  toolFaqHeading: 'Pertanyaan tentang {tool}',
  moreQuestions: '{count} pertanyaan lainnya',
  otherDevices: 'Menandatangani di perangkat lain?',
  openSignTool: 'Buka alat Tanda Tangan & Isi (berbahasa Inggris)',
  relatedHeading: 'Panduan langkah demi langkah untuk alat ini',
  guideRead: 'Baca panduannya',
  guidesAlso: 'Juga:',
  crossLinksKicker: 'Dari rangkaian yang sama',
  crossLinksHeading: 'Alat PDF gratis lainnya yang berjalan di browser',
  crossLinksSubhead: 'Semuanya berjalan di perangkat Anda, gratis, tanpa ada yang diunggah.',
  crossLinksAlso: 'Alat lain:',
  howItWorks: 'Cara kerjanya',
  freeForEveryone: 'Gratis, tanpa daftar, dan file Anda tidak pernah keluar dari perangkat',
  openSourceNote:
    'Kodenya open source dengan lisensi MIT, jadi siapa pun bisa membacanya, <a class="font-medium text-[var(--color-primary-text)]" href="https://github.com/shlomsh/pdkef" target="_blank" rel="noopener noreferrer">melakukan fork di GitHub</a>, atau membagikannya. Alat PDF sederhana seharusnya gratis untuk semua orang.',
  socialImageAlt: 'PDkef - alat PDF gratis yang berjalan sepenuhnya di browser Anda.',
  builtWith: 'Dibuat dengan',
  by: 'oleh',
  authorName: 'Shlomi Shemesh',
  github: 'GitHub',
  reportBug: 'Laporkan bug',
  feedbackAndIdeas: 'Masukan & ide',
  licenses: 'Lisensi',
  about: 'Tentang',
  contact: 'Kontak',
  privacy: 'Privasi',
  googleDriveTrademark: 'Google Drive™ adalah merek dagang Google LLC.',
  toolControlsEnglishNotice: 'Tombol dan menu alat ini masih berbahasa Inggris.',
  starOnGithub: 'Beri bintang',
  openSource: 'Sumber terbuka',
  worksOffline: 'Tanpa internet',
  inEnglish: 'dalam bahasa Inggris',
  lastUpdated: 'Terakhir diperbarui',
  airplaneModeNotice: 'Aktifkan mode pesawat dan coba sendiri. Tetap berfungsi.',
  heroPhoneLine: 'Gratis, privat, langsung di browser Anda.',
  notesHeading: 'Alat PDF gratis, dinilai oleh orang yang memakainya',
  notesIntro: 'Setelah mengunduh, saya bertanya bagaimana hasilnya. Inilah kata mereka.',
  notesBy: '{tool} {place}',
  notesMore: 'Baca selengkapnya',
  notesLess: 'Tampilkan lebih sedikit',
  notesPrevious: 'Catatan sebelumnya',
  notesNext: 'Catatan berikutnya',
  ratingBoardCount: '{count} penilaian dari {countries} negara',
  ratingBoardInvite: 'Penilaian Anda bisa muncul di sini setelah unduhan berikutnya.',
  homepageAriaLabel: 'Beranda PDkef',
  toolDockAriaLabel: 'Alat PDF',
  installGuidesAriaLabel: 'Panduan instalasi per perangkat',
} satisfies DocumentationShellMessages;

/**
 * Adding a locale to `documentationLocales.ts` does not make its documentation
 * publishable. Its reviewed shell copy belongs here too.
 */
export const documentationShellMessages: Partial<Record<DocumentationLocaleId, DocumentationShellMessages>> = {
  en: englishMessages,
  he: hebrewMessages,
  id: indonesianMessages,
};

// QUAL-15: the one field on DocumentationShellMessages that is genuinely
// optional per locale (see its doc comment) - excluded here so a locale that
// has not set it yet (he, id) still passes the "every other field is
// required before publish" check below.
const OPTIONAL_SHELL_MESSAGE_KEYS: ReadonlyArray<keyof DocumentationShellMessages> = ['heroAccent'];

export function assertDocumentationShellMessages(
  locale: DocumentationLocaleId,
  messages: Partial<DocumentationShellMessages> | undefined,
): asserts messages is DocumentationShellMessages {
  const missing = (Object.keys(englishMessages) as Array<keyof DocumentationShellMessages>)
    .filter((key) => !OPTIONAL_SHELL_MESSAGE_KEYS.includes(key) && !messages?.[key]?.trim());
  if (missing.length > 0) {
    throw new Error(
      `Documentation shell messages for ${locale} are required before a page can publish. Missing: ${missing.join(', ')}.`,
    );
  }
}

/** Resolves at build time, so published locales can never silently use English shell copy. */
export function getDocumentationShellMessages(locale: DocumentationLocaleId): DocumentationShellMessages {
  const messages = documentationShellMessages[locale];
  assertDocumentationShellMessages(locale, messages);
  return messages;
}
