import type { DocumentationLocaleId } from '../i18n/documentationLocales';
import { englishOutOfMemory, type OutOfMemoryWords } from '#lib/telemetry/outOfMemory.ts';

/** What the shared page grid (src/shell/pageGrid/PageGrid.tsx) reads from a
 * tool's messages. */
export interface PageGridMessages {
  captionPages: string;
  includePage: string;
  pageIncluded: string;
  pageItemLabel: string;
  pageMoved: string;
  pageRotated: string;
  pageSkipped: string;
  previewClose: string;
  previewLoading: string;
  previewFailed: string;
  previewNext: string;
  previewPrev: string;
  previewRotateLeft: string;
  previewRotateRight: string;
  previewTitle: string;
  rotatePage: string;
  skipPage: string;
  skippedBadge: string;
  /** The heading's whole phrase, so a language with number agreement can inflect it. */
  skippedCountOne: string;
  skippedCountOther: string;
  skippedState: string;
  /** Visible to assistive tech only (sr-only), like the file list's reorderHint. */
  stripHint: string;
  /** A small always-in-the-DOM tooltip word inside each page action button
   * (rotate/skip), shown on hover/focus - the button's `aria-label`
   * stays the real accessible name. */
  tipBringBack: string;
  tipRotate: string;
  tipSkip: string;
}

/** What the shared Download element (src/shell/DownloadElement.tsx) reads from a
 * tool's messages. */
export interface DownloadMessages {
  /** The 'one-file' state's label; only a tool that can block on one file needs it. */
  addOneMore?: string;
  /** The Download element's detail when no page is left to export. */
  allSkipped: string;
  downloadAgain: string;
  downloadLabel: string;
  /** The error state's label when the caller passes no `errorMessage`. */
  buildFailed: string;
  preparingPages: string;
  renderProgress: string;
  savedLabel: string;
}

/**
 * The shell every tool is built on (BasePdfTool: empty-state dropzone, the
 * file identity/control row, the two confirmation dialogs). One catalogue for
 * every tool, because the shell is one component on purpose - see
 * BasePdfTool's header comment on why "start over" is decided once. A tool
 * page passes this alongside its own catalogue; Sign and Redact take it too,
 * since the dropzone and the confirmations are the shell, not the editor.
 */
export interface ShellMessages {
  /** MEM-44: a page tool's PDF engine could not be fetched and there is no connection; the file is fine. */
  offlineNotReady: string;
  /** PDK-177: the part that reads PDFs did not load, after the one automatic reload. The file is fine. */
  readerNotLoaded: string;
  /** PDK-163: opening, saving or compressing a file ran out of memory. Filled by `outOfMemoryLine`. */
  outOfMemory: OutOfMemoryWords;
  /** PDK-253, for the editors (loadPdf.ts): a protection pdf.js does not know; a replacement that could not be read; where the replaced document is. */
  unknownProtection: string;
  replacementGone: string;
  /** After it, or after another reason: the document that stays. */
  stillOpen: string;
  replacedKept: string;
  /** aria-label of the editable output name on Sign and Redact, which set none of their own. */
  fileNameEditableLabel: string;
  dropHereMany: string;
  dropHereOne: string;
  /** Replaces the sheet's heading, by CSS alone, while a file is dragged over the page. */
  dragCaptionMany: string;
  dragCaptionOne: string;
  chooseFilesMany: string;
  chooseFileOne: string;
  privacyLine: string;
  checkingDraft: string;
  dropToAddMore: string;
  dropToReplace: string;
  filesLoaded: string;
  pdfLoaded: string;
  draftSaved: string;
  draftSaving: string;
  draftNotSaved: string;
  /** PDK-163: what to do about it, from the info icon beside it (Scan's own line shows it whole). */
  draftNotSavedInfo: string;
  draftConflict: string;
  /** PDK-195: the file's saved work is from a newer version, so this one saves nothing over it. Short: the file line never wraps. */
  draftNewer: string;
  /** Why, from the info icon beside it (Scan's own line has room and shows it whole). */
  draftNewerInfo: string;
  /** Persistence follow-up (SIGN-06): shown instead of draftSaved once a save
   * has succeeded but this browser has not guaranteed it will keep the
   * result (see draftStore.js's requestStoragePersistence/isStoragePersisted
   * and useDraftPersistence.js's anti-noise gate - scoped to an installed
   * home-screen app, not every ordinary tab). Never shown before a save has
   * succeeded, and never in place of draftNotSaved/draftConflict, which stay
   * the more urgent states. */
  draftUnpersisted: string;
  draftRetentionInfo: string;
  addLabel: string;
  addShort: string;
  addTitle: string;
  replaceLabel: string;
  replaceShort: string;
  replaceTitle: string;
  reloadLabel: string;
  reloadShort: string;
  reloadTitle: string;
  /** PDK-144: an open that takes long. The reader is not ready; it is working on the file; on a large one; Reload could not store the pick. */
  slowOpenReader: string;
  slowOpenFile: string;
  slowOpenLargeFile: string;
  slowOpenNotKept: string;
  clearLabel: string;
  clearShort: string;
  clearTitle: string;
  /** PDK-200: in the installed iPhone app, a file that took a while to make waits for one more tap. */
  saveReadyTitle: string;
  saveReadyBody: string;
  saveReadyConfirm: string;
  cancel: string;
  closeDialog: string;
  replaceDialogTitle: string;
  replaceConfirmFile: string;
  replaceConfirmChoose: string;
  replaceOpening: string;
  replaceChoosing: string;
  replaceUnsaved: string;
  theCurrentPdf: string;
  severalFiles: string;
  clearDialogTitle: string;
  clearConfirm: string;
  clearBody: string;
  clearOf: string;
  /** describeFile (src/lib/text/format.js) page-count clause of the file-info bar,
   * e.g. "3 pages · 1.4 MB" or "Page 2 of 3". */
  pageCountOne: string;
  pageCountOther: string;
  pageOf: string;
  /** Lets describeFile isolate the file size in an RTL page. */
  dir: 'ltr' | 'rtl';
  /** MOBI-09: iOS has no Web Share Target, so the Android share-sheet path
   * this suite is built around doesn't exist there. Shown only on the Sign
   * tool's empty state (BasePdfTool's `showIosFilesHint`), only once
   * `src/lib/app/platform.ts`'s mount-effect check confirms iOS - never on the
   * server render or the first client render, to keep the hydration match
   * FileDropzone.tsx's `recents` comment already documents. Describes the
   * Files-app route, never Web Share Target by name, and never implies iOS
   * gets the Android path. */
  iosFilesHint: string;
  /** MERGE-18 (Route A): the OS picker already lists Google Drive, Dropbox
   * and iCloud. Shown on phones only, after the same mount-effect check as
   * iosFilesHint, on tools that opt in with `showCloudDriveHint`. */
  cloudDriveHint: string;
  /** The link that follows cloudDriveHint, to the English how-to page. Empty where no edition of that page exists
   * (Hebrew), and then no link is drawn. */
  cloudDriveHowTo: string;
  /** Shown only once a file is added, and only when `src/lib/app/browserSupport.ts`
   * places the browser below what pdf.js needs. Never blocks the page. */
  oldBrowserNotice: string;
  /** SEO-46: the quiet rating ask after a download (src/shell/RatingPrompt.tsx). */
  ratingQuestion: string;
  /** After 4 or 5 stars: thanks plus a nudge to share. */
  ratingThanksHigh: string;
  ratingShare: string;
  ratingShareCopied: string;
  ratingStarGithub: string;
  /** After 1 to 3 stars: an invitation to report what went wrong. */
  ratingThanksLow: string;
  ratingTellMe: string;
  /** SEO-48: the optional comment after the stars. */
  ratingCommentLabel: string;
  ratingCommentSend: string;
  ratingCommentThanks: string;
  /** The rating dialog that opens after a finished download (src/shell/RatingModal.tsx). */
  ratingModalTitle: string;
  ratingModalIntro: string;
  ratingNotNow: string;
  ratingExplainTitle: string;
  ratingExplainBody: string;
  ratingExplainLabel: string;
  ratingExplainHint: string;
  ratingBack: string;
  ratingSendFailed: string;
  /** The words typed are not meaningful (isMeaningfulComment): asks for meaningful feedback instead of sending them. */
  ratingWordsUnclear: string;
  /** PDK-143: a change to your own vote, or Show my words, could not be sent (offline). */
  ratingChangeFailed: string;
  ratingThanksTitle: string;
  ratingThanksLowModal: string;
  ratingDone: string;
  ratingWordsLabel: string;
  /** SEO-62: the modal's own five-star thanks (the share line follows it as its own sentence). */
  ratingThanksHighModal: string;
  ratingShareLead: string;
  /** Under the words question, and the signature after it. */
  ratingWordsHint: string;
  ratingWordsSignature: string;
  ratingWordsSigner: string;
  /** The quiet line for a device that already rated: lead, a row of stars, then a tail by how many. */
  ratingVotedLead: string;
  ratingVotedTailHigh: string;
  ratingVotedTailLow: string;
  ratingVotedUnknown: string;
  ratingChange: string;
  ratingShowWords: string;
  ratingWordsNowShown: string;
  ratingWordsPlaceholder: string;
  /** On the note being written, where the board shows a place: the browser never knows which. */
  ratingWordsPlace: string;
  /** Asked once there are words. The two answers send them; ratingWordsClose leaves without sending. */
  ratingWordsAsk: string;
  ratingWordsSendShow: string;
  ratingWordsSendPrivate: string;
  ratingWordsClose: string;
  /** After "Send just to me"; ratingWordsNowShown is the other one. */
  ratingWordsKeptPrivate: string;
  /** Redact's review window (src/shell/ReviewWindow.tsx, PDK-303): stars, then words. `Five` is right after the stars, `Again` on a later visit. */
  reviewAskSub: string;
  reviewFiveTitle: string;
  reviewFiveQuestion: string;
  reviewAgainTitle: string;
  reviewAgainQuestion: string;
  reviewWordsSub: string;
  reviewPlaceholder: string;
  /** The small unticked box under the note: the one place that says, before Send, that words can appear on the site. */
  reviewHide: string;
  reviewThanksTitle: string;
  reviewShown: string;
  reviewHidden: string;
  reviewClose: string;
  ratingHelpPrompt: string;
  ratingReportBug: string;
  ratingSuggestIdea: string;
  /** Aria label of one star button, e.g. "3 stars". */
  ratingStarOne: string;
  ratingStarOther: string;
  /** MERGE-26: the Save to Google Drive button in a finished output's hand-off row. */
  saveToDrive: { save: string; saving: string; saved: string; open: string; openShort: string; more: string; failed: string };
}

/** What the editors' file session says of a file that did not open for a reason of its own (loadPdf.ts). */
export type EditorLoadLines = Pick<ShellMessages, 'offlineNotReady' | 'readerNotLoaded' | 'outOfMemory' | 'unknownProtection' | 'replacementGone' | 'stillOpen' | 'replacedKept'>;

export const editorLoadLines = ({ offlineNotReady, readerNotLoaded, outOfMemory, unknownProtection, replacementGone, stillOpen, replacedKept }: EditorLoadLines): EditorLoadLines =>
  ({ offlineNotReady, readerNotLoaded, outOfMemory, unknownProtection, replacementGone, stillOpen, replacedKept });

export const englishShellMessages: ShellMessages = {
  offlineNotReady: "You're offline, and this tool hadn't finished getting ready to work offline. Connect once more, then open the file again.",
  readerNotLoaded: "PDkef couldn't load the part that reads PDFs. Your file is fine and stays on your device. Check your connection, then reload to try again.",
  outOfMemory: englishOutOfMemory,
  unknownProtection: "This PDF has a kind of protection PDkef can't open. Open it in the app it came from, save a copy without the protection, then try that copy.",
  replacementGone: '{name} didn’t open. It may have been moved or deleted since you picked it.',
  stillOpen: '{open} is still open.',
  replacedKept: '{name} is in your recent files on the home page, with everything you’ve done.',
  fileNameEditableLabel: 'File name, editable',
  dropHereMany: 'Drop PDFs here',
  dropHereOne: 'Drop PDF here',
  dragCaptionMany: 'Let go to add your files',
  dragCaptionOne: 'Let go to add your file',
  chooseFilesMany: 'Choose files',
  chooseFileOne: 'Choose file',
  privacyLine: 'Private. Files never leave your device.',
  checkingDraft: 'Checking for a saved draft…',
  dropToAddMore: 'Drop to add more files',
  dropToReplace: 'Drop to replace the current file',
  filesLoaded: 'Files loaded',
  pdfLoaded: 'PDF loaded',
  draftSaved: 'Draft saved',
  draftSaving: 'Saving draft…',
  draftNotSaved: 'Draft not saved',
  draftNotSavedInfo: "Your latest changes aren't saved on this device. This can happen when a file is very large, or the device is short on memory or space. Download your work before you close this tab.",
  draftNewer: 'Changes are not saved',
  draftNewerInfo: 'Earlier work on this file was saved by a newer version of PDkef. It is kept, and changes here are not saved.',
  draftConflict: 'Newer draft in another tab - saving here will replace it',
  draftUnpersisted: 'Draft saved, but this browser might not keep it - download to be safe',
  draftRetentionInfo: 'Saved on this device for up to 28 days, and only for your 6 most recent files.',
  addLabel: 'Add files',
  addShort: 'Add',
  addTitle: 'Add more files',
  replaceLabel: 'Replace file',
  replaceShort: 'Replace',
  replaceTitle: 'Replace the current file',
  reloadLabel: 'Reload',
  reloadShort: 'Reload',
  reloadTitle: 'Reload the page',
  slowOpenReader: 'PDkef is still loading the part that reads PDFs. Your file is fine and stays on your device. Reload to try again.',
  slowOpenFile: 'This is taking longer than usual. Still opening it.',
  slowOpenLargeFile: "This is a large file, so it's taking longer on this device. Still opening it. Closing other tabs can help.",
  slowOpenNotKept: "Your file couldn't be saved for the reload. Reload, then pick it again.",
  clearLabel: 'Clear all files',
  clearShort: 'Clear',
  clearTitle: 'Remove every file and start again',
  saveReadyTitle: 'Your file is ready',
  saveReadyBody: 'Tap Save, then choose Save to Files or an app to send {file} to.',
  saveReadyConfirm: 'Save',
  cancel: 'Cancel',
  closeDialog: 'Close dialog',
  // MEM-03 (2026-09-15): Replace now always asks, and the question changed
  // meaning - it no longer protects work about to be destroyed (nothing is,
  // any more), it just catches an unintended click and says where the
  // current file is going. See draftStore.js's header comment on the
  // one-memory-space model this replaces the old per-tool-draft warning for.
  replaceDialogTitle: 'Open a different file?',
  replaceConfirmFile: 'Replace file',
  replaceConfirmChoose: 'Choose a file',
  replaceOpening: "Opening {file} closes {current}. It stays in your recent files with everything you've done, so you can come back to it from the home page.",
  replaceChoosing: "This closes {current}. It stays in your recent files with everything you've done, so you can come back to it from the home page.",
  replaceUnsaved: 'This closes {current}. Changes here are not saved, so they will be gone.',
  theCurrentPdf: 'the current PDF',
  severalFiles: '{count} files',
  clearDialogTitle: 'Clear all files?',
  clearConfirm: 'Clear all',
  clearBody: 'This empties the list{of} and the order you put it in. Nothing is removed from your device.',
  clearOf: ' of {summary}',
  pageCountOne: '1 page',
  pageCountOther: '{count} pages',
  pageOf: 'Page {current} of {total}',
  dir: 'ltr',
  iosFilesHint: 'On iPhone or iPad, share the PDF to Files from Mail, WhatsApp, or any other app, then tap Choose file. It opens on Recents, with the file you just saved at the top.',
  cloudDriveHint: 'On a phone, {pick} can open Google Drive, Dropbox or iCloud too.',
  cloudDriveHowTo: 'How to open a PDF from Google Drive',
  oldBrowserNotice: 'This tool needs {browser} {version} or newer to open PDFs. A quick update, or another browser, will do it.',
  ratingQuestion: "You're one of PDkef's early users. It's new, free and open source, and a rating helps more people find it.",
  ratingThanksHigh: "Thank you, that really helps. Know someone who'd use it?",
  ratingShare: 'Share',
  ratingShareCopied: 'Link copied',
  ratingStarGithub: 'Star it on GitHub',
  ratingThanksLow: "Thank you. If something went wrong, I'd love to hear about it.",
  ratingTellMe: 'Tell the team',
  ratingCommentLabel: 'Want to add a few words?',
  ratingCommentSend: 'Send',
  ratingCommentThanks: 'Got it, thank you.',
  ratingModalTitle: 'How did we do?',
  ratingModalIntro: 'Stars help other people find PDkef. A few words help make it better.',
  ratingNotNow: 'Not now',
  ratingExplainTitle: 'Thank you for being honest',
  ratingExplainBody: "I'm sorry it wasn't a great time. What happened, and what would have made it better? Only your stars and these words are sent, never your file.",
  ratingExplainLabel: 'What happened?',
  ratingExplainHint: 'A sentence or two is plenty. It helps me see what to fix.',
  ratingBack: 'Back',
  ratingSendFailed: "That didn't go through just now. Your words are still here, so you can try again.",
  ratingWordsUnclear: 'We would appreciate meaningful feedback.',
  ratingChangeFailed: "That didn't go through just now. You can try again.",
  ratingThanksTitle: 'Thank you',
  ratingThanksLowModal: "Thank you for telling me. I'll use it to make PDkef better.",
  ratingDone: 'Done',
  ratingWordsLabel: 'What would you tell a friend about it?',
  ratingThanksHighModal: 'Thank you, that really helps.',
  ratingShareLead: "Know someone who'd use it?",
  ratingWordsHint: "One line is plenty. It helps the next person know what it's like.",
  ratingWordsSignature: 'I read every one.',
  ratingWordsSigner: 'Shlomi',
  ratingVotedLead: 'You gave PDkef',
  ratingVotedTailHigh: '. Thank you.',
  ratingVotedTailLow: '. Thank you for telling me.',
  ratingVotedUnknown: 'Thank you for rating PDkef.',
  ratingChange: 'Change',
  ratingShowWords: 'Show my words',
  ratingWordsNowShown: 'Thank you. Your words may now appear on the site, with your region and no name.',
  ratingWordsPlaceholder: 'Only if you feel like it',
  ratingWordsPlace: 'Your region and country',
  ratingWordsAsk: 'May PDkef show these words on the site, with your region and no name?',
  ratingWordsSendShow: 'Send and show them',
  ratingWordsSendPrivate: 'Send just to me',
  ratingWordsClose: 'Close without sending',
  ratingWordsKeptPrivate: 'Got it, thank you. Only I will read it.',
  reviewAskSub: "We'd really love your feedback",
  reviewFiveTitle: 'Five stars! Thank you!',
  reviewFiveQuestion: 'What did you need to do today, and how did it go?',
  reviewAgainTitle: 'Your five stars made our day!',
  reviewAgainQuestion: 'What do you use PDkef for, and what do you love?',
  reviewWordsSub: "We'd love a few words too. It really helps us keep going.",
  reviewPlaceholder: 'Write here…',
  reviewHide: "Please don't show this on the site",
  reviewThanksTitle: 'Thank you so much!',
  reviewShown: 'This is how it may look on our site:',
  reviewHidden: 'Our team will read it. Nobody else will see it.',
  reviewClose: 'Close',
  ratingHelpPrompt: 'A bug report goes privately to the team, no account needed. Ideas live on GitHub, where people can answer you.',
  ratingReportBug: 'Report a bug',
  ratingSuggestIdea: 'Suggest an idea',
  ratingStarOne: '1 star',
  ratingStarOther: '{count} stars',
  saveToDrive: {
    save: 'Save to Google Drive',
    saving: 'Saving to Google Drive...',
    saved: 'Saved to My Drive',
    open: 'Open in Google Drive',
    openShort: 'Open',
    more: 'More ways to save',
    failed: 'That did not reach Google Drive. Your file is still here to download.',
  },
};

// Hebrew reviewed by Claude 2026-12-25 (PDK-30), at Shlomi's request.
export const hebrewShellMessages: ShellMessages = {
  offlineNotReady: 'אין חיבור לאינטרנט, והכלי עוד לא סיים להתכונן לעבודה בלי רשת. התחברו פעם נוספת ופתחו את הקובץ שוב.',
  readerNotLoaded: 'PDkef לא הצליח לטעון את החלק שקורא קבצי PDF. הקובץ שלכם תקין ונשאר במכשיר שלכם. בדקו את החיבור לאינטרנט, ואז רעננו ונסו שוב.',
  outOfMemory: {
    file: 'נגמר הזיכרון במכשיר הזה. גודל הקובץ שלכם הוא \u2066{size}\u2069, והעבודה עליו דורשת זיכרון גדול פי כמה מזה.',
    files: 'נגמר הזיכרון במכשיר הזה. הגודל הכולל של הקבצים שלכם הוא \u2066{size}\u2069, והאיחוד שלהם דורש יותר זיכרון מזה.',
    memory: 'במכשיר יש בערך \u2066{gb} GB\u2069 זיכרון, והוא מתחלק בין כל מה שפתוח בו. סגירת לשוניות ואפליקציות אחרות מפנה חלק ממנו.',
    memoryUnknown: 'הזיכרון של המכשיר מתחלק בין כל מה שפתוח בו. סגירת לשוניות ואפליקציות אחרות מפנה חלק ממנו.',
  },
  unknownProtection: 'ל-PDF הזה יש סוג הגנה ש-PDkef לא יכול לפתוח. פתחו אותו בתוכנה שממנה הוא הגיע, שמרו עותק בלי ההגנה, ונסו את העותק.',
  replacementGone: 'הקובץ \u2068{name}\u2069 לא נפתח. ייתכן שהוא הועבר או נמחק מאז שבחרתם אותו.',
  stillOpen: '\u2068{open}\u2069 עדיין פתוח.',
  replacedKept: '\u2068{name}\u2069 נמצא ברשימת הקבצים האחרונים בדף הבית, עם כל מה שעשיתם.',
  fileNameEditableLabel: 'שם הקובץ, ניתן לעריכה',
  dropHereMany: 'גררו לכאן קבצי PDF',
  dropHereOne: 'גררו לכאן קובץ PDF',
  dragCaptionMany: 'גררו לכאן כדי להוסיף קבצים',
  dragCaptionOne: 'גררו לכאן כדי להוסיף קובץ',
  chooseFilesMany: 'בחירת קבצים',
  chooseFileOne: 'בחירת קובץ',
  privacyLine: 'פרטי. הקבצים לא עוזבים את המכשיר שלכם.',
  checkingDraft: 'בודקים אם יש טיוטה שמורה…',
  dropToAddMore: 'שחררו כדי להוסיף קבצים',
  dropToReplace: 'שחררו כדי להחליף את הקובץ הנוכחי',
  filesLoaded: 'הקבצים נטענו',
  pdfLoaded: 'ה-PDF נטען',
  draftSaved: 'הטיוטה נשמרה',
  draftSaving: 'שומרים טיוטה…',
  draftNotSaved: 'הטיוטה לא נשמרה',
  draftNotSavedInfo: 'השינויים האחרונים שלכם לא נשמרו במכשיר הזה. זה יכול לקרות כשהקובץ גדול מאוד, או כשחסר במכשיר זיכרון או מקום פנוי. הורידו את העבודה שלכם לפני שתסגרו את הלשונית.',
  draftNewer: 'השינויים לא נשמרים',
  draftNewerInfo: 'העבודה הקודמת על הקובץ נשמרה בגרסה חדשה יותר של PDkef. היא נשארת שמורה, והשינויים כאן לא נשמרים.',
  draftConflict: 'יש טיוטה חדשה יותר בלשונית אחרת. שמירה כאן תחליף אותה',
  draftUnpersisted: 'הטיוטה נשמרה, אבל הדפדפן עלול למחוק אותה - כדאי להוריד ליתר ביטחון',
  draftRetentionInfo: 'נשמר רק במכשיר הזה, למשך עד 28 יום, ועבור 6 הקבצים האחרונים שלכם.',
  addLabel: 'הוספת קבצים',
  addShort: 'הוספה',
  addTitle: 'הוספת קבצים נוספים',
  replaceLabel: 'החלפת קובץ',
  replaceShort: 'החלפה',
  replaceTitle: 'החלפת הקובץ הנוכחי',
  reloadLabel: 'רענון',
  reloadShort: 'רענון',
  reloadTitle: 'רענון הדף',
  slowOpenReader: 'PDkef עדיין טוען את החלק שקורא קבצי PDF. הקובץ שלכם תקין ונשאר במכשיר שלכם. אפשר לרענן ולנסות שוב.',
  slowOpenFile: 'זה לוקח יותר זמן מהרגיל. הקובץ עדיין נפתח.',
  slowOpenLargeFile: 'זה קובץ גדול, ולכן הפתיחה לוקחת יותר זמן במכשיר הזה. הקובץ עדיין נפתח. סגירת לשוניות אחרות יכולה לעזור.',
  slowOpenNotKept: 'לא הצלחנו לשמור את הקובץ לקראת הרענון. רעננו את הדף ובחרו אותו שוב.',
  clearLabel: 'ניקוי כל הקבצים',
  clearShort: 'ניקוי',
  clearTitle: 'הסרת כל הקבצים והתחלה מחדש',
  saveReadyTitle: 'הקובץ שלכם מוכן',
  saveReadyBody: 'לחצו על שמירה, ובחרו אם לשמור את {file} בקבצים או לשלוח אותו לאפליקציה אחרת.',
  saveReadyConfirm: 'שמירה',
  cancel: 'ביטול',
  closeDialog: 'סגירת החלון',
  replaceDialogTitle: 'לפתוח קובץ אחר?',
  replaceConfirmFile: 'החלפת קובץ',
  replaceConfirmChoose: 'בחירת קובץ',
  replaceOpening: 'פתיחת {file} סוגרת את {current}. הוא נשאר ברשימת הקבצים האחרונים עם כל מה שעשיתם, כך שתוכלו לחזור אליו מדף הבית.',
  replaceChoosing: 'הפעולה הזו סוגרת את {current}. הוא נשאר ברשימת הקבצים האחרונים עם כל מה שעשיתם, כך שתוכלו לחזור אליו מדף הבית.',
  replaceUnsaved: 'הפעולה הזו סוגרת את {current}. השינויים כאן לא נשמרים, ולכן הם יאבדו.',
  theCurrentPdf: 'ה-PDF הנוכחי',
  severalFiles: '{count} קבצים',
  clearDialogTitle: 'לנקות את כל הקבצים?',
  clearConfirm: 'ניקוי הכול',
  clearBody: 'הרשימה{of} תתרוקן, והסדר שקבעתם יימחק. שום דבר לא נמחק מהמכשיר שלכם.',
  clearOf: ' של {summary}',
  pageCountOne: '1 עמוד',
  pageCountOther: '{count} עמודים',
  pageOf: 'עמוד {current} מתוך {total}',
  dir: 'rtl',
  iosFilesHint: 'באייפון או אייפד, שתפו את קובץ ה-PDF ל-Files מתוך Mail, WhatsApp או כל אפליקציה אחרת, ואז לחצו על בחירת קובץ. הוא ייפתח בכרטיסיית "אחרונים" ב-Files, עם הקובץ ששמרתם הרגע למעלה.',
  cloudDriveHint: 'בטלפון, {pick} יכולה לפתוח גם את Google Drive, Dropbox או iCloud.',
  cloudDriveHowTo: '',
  oldBrowserNotice: 'כדי לפתוח קבצי PDF בכלי הזה צריך {browser} {version} ומעלה. עדכון קצר, או דפדפן אחר, יסדרו את זה.',
  ratingQuestion: 'אתם מהמשתמשים הראשונים של PDkef. הוא חדש, חינמי ובקוד פתוח, ודירוג עוזר לאנשים נוספים למצוא אותו.',
  ratingThanksHigh: 'תודה רבה, זה עוזר מאוד. מכירים מישהו שיוכל להשתמש בזה?',
  ratingShare: 'שתפו',
  ratingShareCopied: 'הקישור הועתק',
  ratingStarGithub: 'כוכב ב-GitHub',
  ratingThanksLow: 'תודה. אם משהו השתבש, אשמח לשמוע על זה.',
  ratingTellMe: 'לספר לצוות',
  ratingCommentLabel: 'רוצים להוסיף כמה מילים?',
  ratingCommentSend: 'שליחה',
  ratingCommentThanks: 'קיבלתי, תודה.',
  ratingModalTitle: 'איך היינו?',
  ratingModalIntro: 'כוכבים עוזרים לאנשים אחרים למצוא את PDkef. כמה מילים עוזרות לשפר אותו.',
  ratingNotNow: 'לא עכשיו',
  ratingExplainTitle: 'תודה על הכנות',
  ratingExplainBody: 'מצטער שזה לא היה נעים. מה קרה, ומה היה עושה את זה טוב יותר? נשלחים רק הכוכבים והמילים האלה, אף פעם לא הקובץ שלכם.',
  ratingExplainLabel: 'מה קרה?',
  ratingExplainHint: 'משפט או שניים מספיקים. זה עוזר לי להבין מה לתקן.',
  ratingBack: 'חזרה',
  ratingSendFailed: 'זה לא יצא הפעם. המילים שלכם עדיין כאן, אפשר לנסות שוב.',
  ratingWordsUnclear: 'נשמח למשוב משמעותי.',
  ratingChangeFailed: 'זה לא יצא הפעם. אפשר לנסות שוב.',
  ratingThanksTitle: 'תודה',
  ratingThanksLowModal: 'תודה ששיתפתם אותי. אשתמש בזה כדי לשפר את PDkef.',
  ratingDone: 'סיום',
  ratingWordsLabel: 'מה הייתם מספרים עליו לחבר?',
  ratingThanksHighModal: 'תודה רבה, זה עוזר מאוד.',
  ratingShareLead: 'מכירים מישהו שיוכל להשתמש בזה?',
  ratingWordsHint: 'שורה אחת מספיקה. היא עוזרת למי שיגיע אחריכם לדעת איך זה.',
  ratingWordsSignature: 'אני קורא אישית כל פידבק.',
  ratingWordsSigner: 'שלומי',
  ratingVotedLead: 'נתתם ל-PDkef',
  ratingVotedTailHigh: '. תודה.',
  ratingVotedTailLow: '. תודה ששיתפתם אותי.',
  ratingVotedUnknown: 'תודה שדירגתם את PDkef.',
  ratingChange: 'שינוי',
  ratingShowWords: 'הציגו את המילים שלי',
  ratingWordsNowShown: 'תודה. המילים שלכם עשויות להופיע עכשיו באתר, עם האזור שלכם ובלי שם.',
  ratingWordsPlaceholder: 'רק אם בא לכם',
  ratingWordsPlace: 'האזור והמדינה שלכם',
  ratingWordsAsk: 'אפשר להציג את המילים האלה באתר, עם האזור שלכם ובלי שם?',
  ratingWordsSendShow: 'לשלוח ולהציג',
  ratingWordsSendPrivate: 'לשלוח רק אליי',
  ratingWordsClose: 'סגירה בלי לשלוח',
  ratingWordsKeptPrivate: 'קיבלתי, תודה. רק אני אקרא את זה.',
  reviewAskSub: 'מאוד נשמח לפידבק',
  reviewFiveTitle: 'חמישה כוכבים! תודה!',
  reviewFiveQuestion: 'מה הייתם צריכים לעשות היום, ואיך הלך?',
  reviewAgainTitle: 'עשיתם לנו את היום!',
  // The invisible \u2060 keeps the hyphen and the name on one line.
  reviewAgainQuestion: 'למה אתם משתמשים ב-\u2060PDkef, ומה אתם הכי אוהבים בו?',
  reviewWordsSub: 'נשמח מאוד גם לכמה מילים מכם. זה באמת עוזר לנו להמשיך.',
  reviewPlaceholder: 'כתבו כאן…',
  reviewHide: 'נא לא להציג באתר',
  reviewThanksTitle: 'תודה רבה לכם!',
  reviewShown: 'כך זה עשוי להיראות באתר שלנו:',
  reviewHidden: 'הצוות שלנו יקרא את זה. אף אחד אחר לא יראה.',
  reviewClose: 'סגירה',
  ratingHelpPrompt: 'דיווח על באג מגיע לצוות באופן פרטי, בלי חשבון. לרעיונות יש מקום ב-GitHub, ושם אפשר לקבל תשובה.',
  ratingReportBug: 'דיווח על באג',
  ratingSuggestIdea: 'הצעת רעיון',
  ratingStarOne: 'כוכב אחד',
  ratingStarOther: '{count} כוכבים',
  saveToDrive: {
    save: 'שמירה ב-Google Drive',
    saving: 'שומר ב-Google Drive...',
    saved: 'נשמר ב"האחסון שלי"',
    open: 'פתיחה ב-Google Drive',
    openShort: 'פתיחה',
    more: 'עוד דרכים לשמור',
    failed: 'הקובץ לא הגיע ל-Google Drive. הוא עדיין כאן להורדה.',
  },
};

const indonesianShellMessages: ShellMessages = {
  offlineNotReady: 'Anda sedang offline, dan alat ini belum selesai bersiap untuk bekerja tanpa internet. Sambungkan sekali lagi, lalu buka filenya lagi.',
  readerNotLoaded: 'PDkef tidak dapat memuat bagian yang membaca PDF. File Anda baik-baik saja dan tetap di perangkat Anda. Periksa koneksi Anda, lalu muat ulang untuk mencoba lagi.',
  outOfMemory: {
    file: 'Perangkat ini kehabisan memori. Ukuran file Anda {size}, dan mengerjakannya butuh memori beberapa kali lipat dari itu.',
    files: 'Perangkat ini kehabisan memori. Ukuran semua file Anda {size}, dan menggabungkannya butuh memori lebih dari itu.',
    memory: 'Perangkat ini punya memori sekitar {gb} GB, dipakai bersama oleh semua yang sedang terbuka. Menutup tab dan aplikasi lain membebaskan sebagian.',
    memoryUnknown: 'Memori perangkat dipakai bersama oleh semua yang sedang terbuka. Menutup tab dan aplikasi lain membebaskan sebagian.',
  },
  unknownProtection: 'PDF ini memakai jenis perlindungan yang tidak bisa dibuka PDkef. Buka di aplikasi asalnya, simpan salinan tanpa perlindungan itu, lalu coba salinan tersebut.',
  replacementGone: '{name} tidak dapat dibuka. File itu mungkin sudah dipindahkan atau dihapus sejak Anda memilihnya.',
  stillOpen: '{open} masih terbuka.',
  replacedKept: '{name} ada di daftar file terbaru Anda di halaman utama, lengkap dengan semua yang sudah Anda kerjakan.',
  fileNameEditableLabel: 'Nama file, bisa diedit',
  dropHereMany: 'Letakkan PDF di sini',
  dropHereOne: 'Letakkan PDF di sini',
  dragCaptionMany: 'Lepaskan untuk menambahkan file Anda',
  dragCaptionOne: 'Lepaskan untuk menambahkan file Anda',
  chooseFilesMany: 'Pilih file',
  chooseFileOne: 'Pilih file',
  privacyLine: 'Pribadi. File tidak pernah meninggalkan perangkat Anda.',
  checkingDraft: 'Memeriksa draf tersimpan…',
  dropToAddMore: 'Lepaskan untuk menambah file',
  dropToReplace: 'Lepaskan untuk mengganti file saat ini',
  filesLoaded: 'File dimuat',
  pdfLoaded: 'PDF dimuat',
  draftSaved: 'Draf tersimpan',
  draftSaving: 'Menyimpan draf…',
  draftNotSaved: 'Draf tidak tersimpan',
  draftNotSavedInfo: 'Perubahan terakhir Anda belum tersimpan di perangkat ini. Ini bisa terjadi jika file sangat besar, atau perangkat kekurangan memori atau ruang. Unduh hasil kerja Anda sebelum menutup tab ini.',
  draftNewer: 'Perubahan tidak disimpan',
  draftNewerInfo: 'Pekerjaan sebelumnya pada file ini disimpan oleh versi PDkef yang lebih baru. Pekerjaan itu tetap tersimpan, dan perubahan di sini tidak disimpan.',
  draftConflict: 'Ada draf yang lebih baru di tab lain - menyimpan di sini akan menggantinya',
  draftUnpersisted: 'Draf tersimpan, tetapi browser ini mungkin tidak menyimpannya terus - unduh agar aman',
  draftRetentionInfo: 'Disimpan di perangkat ini hingga 28 hari, dan hanya untuk 6 file terbaru Anda.',
  addLabel: 'Tambah file',
  addShort: 'Tambah',
  addTitle: 'Tambah file lain',
  replaceLabel: 'Ganti file',
  replaceShort: 'Ganti',
  replaceTitle: 'Ganti file saat ini',
  reloadLabel: 'Muat ulang',
  reloadShort: 'Muat ulang',
  reloadTitle: 'Muat ulang halaman',
  slowOpenReader: 'PDkef masih memuat bagian yang membaca PDF. File Anda baik-baik saja dan tetap di perangkat Anda. Muat ulang untuk mencoba lagi.',
  slowOpenFile: 'Ini lebih lama dari biasanya. File masih dibuka.',
  slowOpenLargeFile: 'File ini besar, jadi butuh waktu lebih lama di perangkat ini. File masih dibuka. Menutup tab lain bisa membantu.',
  slowOpenNotKept: 'File Anda tidak bisa disimpan untuk dimuat ulang. Muat ulang halaman, lalu pilih lagi.',
  clearLabel: 'Hapus semua file',
  clearShort: 'Hapus',
  clearTitle: 'Singkirkan semua file dan mulai lagi',
  saveReadyTitle: 'File Anda siap',
  saveReadyBody: 'Ketuk Simpan, lalu pilih Simpan ke File atau aplikasi tujuan untuk {file}.',
  saveReadyConfirm: 'Simpan',
  cancel: 'Batal',
  closeDialog: 'Tutup dialog',
  replaceDialogTitle: 'Buka file lain?',
  replaceConfirmFile: 'Ganti file',
  replaceConfirmChoose: 'Pilih file',
  replaceOpening: 'Membuka {file} akan menutup {current}. File itu tetap ada di file terbaru beserta semua yang sudah Anda kerjakan, sehingga Anda bisa kembali ke sana dari beranda.',
  replaceChoosing: 'Ini akan menutup {current}. File itu tetap ada di file terbaru beserta semua yang sudah Anda kerjakan, sehingga Anda bisa kembali ke sana dari beranda.',
  replaceUnsaved: 'Ini akan menutup {current}. Perubahan di sini tidak disimpan, jadi akan hilang.',
  theCurrentPdf: 'PDF saat ini',
  severalFiles: '{count} file',
  clearDialogTitle: 'Hapus semua file?',
  clearConfirm: 'Hapus semua',
  clearBody: 'Ini mengosongkan daftar{of} dan urutan yang Anda atur. Tidak ada yang dihapus dari perangkat Anda.',
  clearOf: ' berisi {summary}',
  pageCountOne: '1 halaman',
  pageCountOther: '{count} halaman',
  pageOf: 'Halaman {current} dari {total}',
  dir: 'ltr',
  iosFilesHint: 'Di iPhone atau iPad, bagikan PDF ke Files dari Mail, WhatsApp, atau aplikasi lain, lalu ketuk Pilih file. File terbuka di Terbaru, dengan file yang baru Anda simpan di bagian atas.',
  cloudDriveHint: 'Di ponsel, {pick} juga bisa membuka Google Drive, Dropbox, atau iCloud.',
  cloudDriveHowTo: 'Cara membuka PDF dari Google Drive',
  oldBrowserNotice: 'Alat ini memerlukan {browser} {version} atau yang lebih baru untuk membuka PDF. Pembaruan singkat, atau browser lain, akan menyelesaikannya.',
  ratingQuestion: 'Anda salah satu pengguna awal PDkef. Alat ini baru, gratis, dan open source, dan peringkat membantu lebih banyak orang menemukannya.',
  ratingThanksHigh: 'Terima kasih, ini sangat membantu. Kenal seseorang yang bisa memakainya?',
  ratingShare: 'Bagikan',
  ratingShareCopied: 'Tautan disalin',
  ratingStarGithub: 'Beri bintang di GitHub',
  ratingThanksLow: 'Terima kasih. Jika ada yang tidak berjalan baik, saya ingin mendengarnya.',
  ratingTellMe: 'Beri tahu tim',
  ratingCommentLabel: 'Ingin menambahkan beberapa kata?',
  ratingCommentSend: 'Kirim',
  ratingCommentThanks: 'Diterima, terima kasih.',
  ratingModalTitle: 'Bagaimana hasilnya?',
  ratingModalIntro: 'Bintang membantu orang lain menemukan PDkef. Beberapa kata membantu membuatnya lebih baik.',
  ratingNotNow: 'Nanti saja',
  ratingExplainTitle: 'Terima kasih sudah jujur',
  ratingExplainBody: 'Maaf pengalamannya kurang baik. Apa yang terjadi, dan apa yang bisa membuatnya lebih baik? Hanya bintang dan kata-kata ini yang dikirim, tidak pernah file Anda.',
  ratingExplainLabel: 'Apa yang terjadi?',
  ratingExplainHint: 'Satu atau dua kalimat sudah cukup. Ini membantu saya melihat apa yang perlu diperbaiki.',
  ratingBack: 'Kembali',
  ratingSendFailed: 'Tadi tidak terkirim. Tulisan Anda masih ada di sini, jadi Anda bisa mencoba lagi.',
  ratingWordsUnclear: 'Kami akan menghargai masukan yang bermakna.',
  ratingChangeFailed: 'Tadi tidak terkirim. Anda bisa mencoba lagi.',
  ratingThanksTitle: 'Terima kasih',
  ratingThanksLowModal: 'Terima kasih sudah memberi tahu saya. Saya akan memakainya untuk membuat PDkef lebih baik.',
  ratingDone: 'Selesai',
  ratingWordsLabel: 'Apa yang akan Anda ceritakan kepada teman tentang ini?',
  ratingThanksHighModal: 'Terima kasih, ini sangat membantu.',
  ratingShareLead: 'Kenal seseorang yang bisa memakainya?',
  ratingWordsHint: 'Satu baris sudah cukup. Ini membantu orang berikutnya tahu seperti apa rasanya.',
  ratingWordsSignature: 'Saya membaca setiap tulisan.',
  ratingWordsSigner: 'Shlomi',
  ratingVotedLead: 'Anda memberi PDkef',
  ratingVotedTailHigh: '. Terima kasih.',
  ratingVotedTailLow: '. Terima kasih sudah memberi tahu saya.',
  ratingVotedUnknown: 'Terima kasih sudah menilai PDkef.',
  ratingChange: 'Ubah',
  ratingShowWords: 'Tampilkan kata-kata saya',
  ratingWordsNowShown: 'Terima kasih. Kata-kata Anda kini bisa muncul di situs, dengan wilayah Anda dan tanpa nama.',
  ratingWordsPlaceholder: 'Hanya jika Anda mau',
  ratingWordsPlace: 'Wilayah dan negara Anda',
  ratingWordsAsk: 'Bolehkah PDkef menampilkan kata-kata ini di situs, dengan wilayah Anda dan tanpa nama?',
  ratingWordsSendShow: 'Kirim dan tampilkan',
  ratingWordsSendPrivate: 'Kirim ke saya saja',
  ratingWordsClose: 'Tutup tanpa mengirim',
  ratingWordsKeptPrivate: 'Diterima, terima kasih. Hanya saya yang akan membacanya.',
  reviewAskSub: 'Kami senang sekali mendengar pendapat Anda',
  reviewFiveTitle: 'Lima bintang! Terima kasih!',
  reviewFiveQuestion: 'Apa yang perlu Anda kerjakan hari ini, dan bagaimana hasilnya?',
  reviewAgainTitle: 'Lima bintang Anda membuat kami bahagia!',
  reviewAgainQuestion: 'Untuk apa Anda memakai PDkef, dan apa yang paling Anda sukai?',
  reviewWordsSub: 'Kami juga ingin membaca beberapa kata dari Anda. Ini sungguh membantu kami terus melangkah.',
  reviewPlaceholder: 'Tulis di sini…',
  reviewHide: 'Mohon jangan tampilkan ini di situs',
  reviewThanksTitle: 'Terima kasih banyak!',
  reviewShown: 'Beginilah tampilannya nanti jika muncul di situs kami:',
  reviewHidden: 'Tim kami akan membacanya. Tidak ada orang lain yang akan melihatnya.',
  reviewClose: 'Tutup',
  ratingHelpPrompt: 'Laporan bug dikirim secara pribadi ke tim, tanpa akun. Ide bisa ditulis di GitHub, dan di sana Anda bisa mendapat balasan.',
  ratingReportBug: 'Laporkan bug',
  ratingSuggestIdea: 'Usulkan ide',
  ratingStarOne: '1 bintang',
  ratingStarOther: '{count} bintang',
  saveToDrive: {
    save: 'Simpan ke Google Drive',
    saving: 'Menyimpan ke Google Drive...',
    saved: 'Tersimpan di Drive Saya',
    open: 'Buka di Google Drive',
    openShort: 'Buka',
    more: 'Cara lain untuk menyimpan',
    failed: 'Itu tidak sampai ke Google Drive. File Anda masih ada di sini untuk diunduh.',
  },
};

const shellMessages: Partial<Record<DocumentationLocaleId, ShellMessages>> = {
  en: englishShellMessages,
  he: hebrewShellMessages,
  id: indonesianShellMessages,
};

export function getShellMessages(locale: DocumentationLocaleId): ShellMessages | undefined {
  return shellMessages[locale];
}
