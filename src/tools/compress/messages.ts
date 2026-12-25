import type { DocumentationLocaleId } from '../../i18n/documentationLocales';

export interface CompressMessages {
  /** Text direction; a size inside a sentence is bidi-isolated when 'rtl'. */
  dir: 'ltr' | 'rtl';
  /** aria-label of the editable output name above the preview. */
  fileNameLabel: string;
  skippedOne: string;
  skippedMany: string;
  levelHighDesc: string;
  levelMediumDesc: string;
  levelLowDesc: string;
  targetDesc: string;
  targetSizeLabel: string;
  levelPickerLabel: string;
  levelHighShort: string;
  levelMediumShort: string;
  levelLowShort: string;
  targetShort: string;
  percentSmaller: string;
  stripShareNote: string;
  stripShareLowNote: string;
  compressing: string;
  dropHint: string;
  compressionFailedTitle: string;
  compressionFailedBody: string;
  tryAgain: string;
  originalSize: string;
  spaceSaved: string;
  savedPercent: string;
  closestAchievable: string;
  rasterizeNotice: string;
  downloadLabel: string;
  shareLabel: string;
  loaded: string;
  starting: string;
  complete: string;
  failed: string;
  sharedSuccessfully: string;
  sharingCanceled: string;
  shareError: string;
  /* One island now accepts a PDF, JPEG or PNG (the board-epic-cleanup merge
   * of the standalone Compress Image tool into this one) and dispatches by
   * file type at runtime, so its message catalogue carries both flavours.
   * Every key below this line is the image half - added where a PDF and an
   * image result need genuinely different wording (a title, a failure
   * reason, a unit of work); a key above this line already reads correctly
   * for either kind (sizes, "compressing…", the shared shell strings) and is
   * not duplicated. See PdfCompressTool.tsx's `kind` dispatch. */
  imageCompressionFailedBody: string;
  /** A photo past what this browser can draw. '{size}' is its pixels, as 17000 × 17000. */
  photoTooLargeTitle: string;
  photoTooLargeBody: string;
  originalDimensions: string;
  outputDimensions: string;
  imageClosestAchievable: string;
  formatNotice: string;
  passthroughNotice: string;
  /** A PDF that re-rendering would only make bigger: handed back untouched. */
  alreadySmallTitle: string;
  /** The image path could not open the PDF without its password. */
  lockedTitle: string;
  unsupportedTitle: string;
  underTargetTitle: string;
  imageUnderTargetTitle: string;
  alreadySmallNotice: string;
  alreadySmallTargetNotice: string;
  lessThanOnePercent: string;
  asImagesSize: string;
  keptOriginal: string;
  alreadySmallComplete: string;
  flattenLabel: string;
  flattenHint: string;
  /** The same switch on a PDF with no text: only the softening applies. */
  flattenHintNoText: string;
  slightGainTitle: string;
  slightGainCompactNotice: string;
  slightGainExtremeHint: string;
  slightGainKeptNotice: string;
  imagesTargetMissedNotice: string;
  imagesNoImagesNotice: string;
  imagesNoGainNotice: string;
  imagesUnsupportedNotice: string;
  imagesEncryptedNotice: string;
  imageLoaded: string;
  imageComplete: string;
  missedTarget: string;
  imageFailed: string;
  imageSharedSuccessfully: string;
  imageSharingCanceled: string;
  /* Button anchor (SEO-25, 2026-09-12): the Download element's detail line and the
   * compare toggle's two states. Shared by the PDF and image halves alike -
   * both compute the same shape of detail line and use the same toggle. */
  downloadDetailClosest: string;
  compareRendering: string;
  compareRenderFailed: string;
  compareFullscreenLabel: string;
  compareCloseLabel: string;
  compareBeforeLabel: string;
  compareAfterLabel: string;
  /** alt text of a compare image: the label, then the page. */
  comparePageAlt: string;
  compareSliderLabel: string;
  compareCaptionImage: string;
  compareCaptionPdf: string;
  compareCaptionPdfSingle: string;
  /** ENC-08: the protected-file state (src/shell/NeedsUnlock.tsx), shown for a PDF that needs a password. */
  protectedNeedsPasswordTitle: string;
  protectedNeedsPasswordBody: string;
  protectedUnlockIt: string;
  protectedHandoffFailed: string;
  /** ARCH-41: the shared finish (src/shell/DownloadElement.tsx, PhoneFinish, FinishRow). */
  savedLabel: string;
  downloadAgain: string;
  /** The Download element while compressing; the count is unused, the progress is in renderProgress. */
  preparingPages: string;
  renderProgress: string;
  buildFailed: string;
  allSkipped: string;
  downloadShort: string;
  readyAnnouncement: string;
  closeStrip: string;
  handoffFailed: string;
  /** SEO-68: the quiet control after an exact-size result. {size} is the size with its unit, e.g. "200 KB". */
  copyPresetLink: string;
  /** SEO-68: shown for a moment after the link is copied. {size} as in copyPresetLink. */
  copyPresetLinkDone: string;
  /** SEO-68: the label of the read-only field shown when the browser refuses to copy. */
  copyPresetLinkManual: string;
  handoffSign: string;
  handoffMerge: string;
  /** COMP-04: several photos at once (components/BatchList.tsx). {target} is a size like "50 KB". */
  batchLabel: string;
  batchLoaded: string;
  batchWorking: string;
  batchAllMet: string;
  batchSomeMissed: string;
  batchMetOf: string;
  batchMissedOne: string;
  batchMissedMany: string;
  batchFailedOne: string;
  batchFailedMany: string;
  batchRowWaiting: string;
  batchRowWorking: string;
  batchRowMet: string;
  batchRowKept: string;
  batchRowMissed: string;
  batchRowFailed: string;
  /** Under a set's photo this browser could not redraw: a tile is narrow, so two lines at most. */
  batchRowTooLarge: string;
  batchRowSave: string;
  batchRowSaveLabel: string;
  batchRowOpenLabel: string;
  batchBack: string;
  batchTileKept: string;
  batchPosition: string;
  batchPrevious: string;
  batchNext: string;
  batchSharedSuccessfully: string;
  batchSharingCanceled: string;
  batchLeftOutPdfOne: string;
  batchLeftOutPdfMany: string;
}

export const englishCompressMessages: CompressMessages = {
  dir: 'ltr',
  fileNameLabel: 'Output file name',
  skippedOne: 'Skipped "{name}" - not a PDF, JPG or PNG.',
  skippedMany: 'Skipped {count} files - not PDF, JPG or PNG files.',
  levelHighDesc: 'The smallest file. Photos and scans are scaled down the most.',
  levelMediumDesc: 'A good balance of size and clarity for most documents.',
  levelLowDesc: 'A lighter touch. Images stay close to the original.',
  targetDesc: 'Compress down to a specific file size, e.g. for a 100KB upload limit.',
  targetSizeLabel: 'Target size',
  levelPickerLabel: 'How small',
  levelHighShort: 'Smallest',
  levelMediumShort: 'Balanced',
  levelLowShort: 'Sharpest',
  targetShort: 'Exact size',
  percentSmaller: '{percent}% smaller',
  stripShareNote: 'Images are {share} of this PDF, the part that gets smaller.',
  stripShareLowNote: 'Most of this PDF is text. Images are {share} of it.',
  compressing: 'Compressing…',
  dropHint: 'Drop a PDF or image here',
  compressionFailedTitle: 'Compression failed.',
  tryAgain: 'Try again',
  compressionFailedBody: 'The file may be password-protected or corrupted. Please try another PDF.',
  originalSize: 'Original size',
  spaceSaved: 'Space saved',
  savedPercent: 'Saved {percent}%',
  closestAchievable: "Closest achievable size: {size} couldn't be reached without making the document unreadable, so this is the smallest readable result.",
  rasterizeNotice: 'Notice: Compression rasterizes PDF pages into images to reduce file size. Embedded links and text selection/copying will be disabled on the compressed document.',
  downloadLabel: 'Download',
  shareLabel: 'Share',
  loaded: 'File "{name}" loaded.',
  starting: 'Starting PDF compression...',
  complete: 'PDF compression complete. Your file is ready.',
  failed: 'PDF compression failed.',
  sharedSuccessfully: 'Compressed PDF shared successfully.',
  sharingCanceled: 'Sharing canceled. Your compressed PDF is still ready.',
  shareError: 'Could not open the share sheet. Please try again.',
  imageCompressionFailedBody: 'The file may be corrupted or an unsupported image. Please try another JPG or PNG.',
  photoTooLargeTitle: 'This photo didn’t compress.',
  photoTooLargeBody: 'At {size} pixels it may be too large for this browser. Try a smaller copy, or another browser.',
  originalDimensions: 'Original dimensions',
  outputDimensions: 'Output dimensions',
  imageClosestAchievable: "Closest achievable size: {size} couldn't be reached on this photo without making it unusable, so this is the smallest result found.",
  formatNotice: 'Notice: once compressed, the output is a JPEG. A transparent PNG background is filled in white, and re-encoding drops EXIF metadata, including location. A screenshot or scan of text can show visible JPEG artefacts, especially at a small target.',
  passthroughNotice: 'Already under the target, so the file is untouched: same file, same format, nothing re-encoded.',
  alreadySmallTitle: 'Already as small as it gets',
  lockedTitle: 'This PDF is locked',
  unsupportedTitle: 'Left as it was',
  underTargetTitle: 'Already under your target',
  imageUnderTargetTitle: 'Already under your target',
  alreadySmallNotice: "Turned into images, this PDF came to {raster}, more than the {original} it is now, so there was nothing to gain. I've kept your original as it is, text and links included.",
  alreadySmallTargetNotice: "Turned into images, this PDF came to {raster}, more than the {original} it is now, so {target} can't be reached this way. I've kept your original as it is, text and links included.",
  lessThanOnePercent: 'less than 1%',
  asImagesSize: 'As images',
  keptOriginal: 'None, original kept',
  alreadySmallComplete: 'This PDF is already as small as it gets, so it is unchanged.',
  flattenLabel: 'Turn pages into pictures',
  flattenHint: 'The smallest size for scans. Text stops being selectable, links stop working, and small text gets softer.',
  flattenHintNoText: 'The smallest size for scans. Small detail gets softer.',
  slightGainTitle: 'Only a little smaller',
  slightGainCompactNotice: 'The images in this PDF were already compact, so making them smaller saved {saving}.',
  slightGainExtremeHint: '"Smallest" can go further, and photos look soft when zoomed in.',
  slightGainKeptNotice: "Most of the image data in this PDF is stored in a way I can't recompress, so it stayed as it was and this saved {saving}. Turning the pages into pictures, with the switch above, can go smaller.",
  imagesTargetMissedNotice: 'Shrinking the images got this PDF to {size}, above your {target} target. Turning the pages into pictures, with the switch above, can go smaller.',
  imagesNoImagesNotice: 'There are no images in this PDF, so there was nothing to make smaller. Your original is unchanged.',
  imagesNoGainNotice: 'The images in this PDF are already compact, so making them smaller saved nothing. Your original is unchanged.',
  imagesUnsupportedNotice: "The images in this PDF are stored in a way I can't recompress, so nothing was changed. Turning the pages into pictures still works, with the switch above.",
  imagesEncryptedNotice: "This PDF is locked, so its images can't be recompressed here. Your original is unchanged. If you have its password, unlock it first, then compress it.",
  imageLoaded: 'File "{name}" loaded.',
  imageComplete: 'Image compression complete. Your file is ready.',
  missedTarget: 'Target missed. Showing the smallest result found instead.',
  imageFailed: 'Image compression failed.',
  imageSharedSuccessfully: 'Compressed image shared successfully.',
  imageSharingCanceled: 'Sharing canceled. Your compressed image is still ready.',
  downloadDetailClosest: 'closest achievable: {size}',
  compareRendering: 'Rendering page 1 for comparison…',
  compareRenderFailed: "Couldn't render a preview for this file.",
  compareFullscreenLabel: 'Full screen',
  compareCloseLabel: 'Close',
  compareBeforeLabel: 'Original',
  compareAfterLabel: 'Compressed',
  comparePageAlt: '{label} - page 1',
  compareSliderLabel: 'Compare original and compressed page 1',
  compareCaptionImage: 'Drag to compare the original and the compressed image.',
  compareCaptionPdf: 'Drag to compare page 1 with the original.',
  compareCaptionPdfSingle: 'Drag to compare the original and the compressed page.',
  protectedNeedsPasswordTitle: 'This PDF has a password',
  protectedNeedsPasswordBody: 'Unlock opens it on your device, then you can compress it.',
  protectedUnlockIt: 'Unlock it',
  protectedHandoffFailed: "Couldn't open Unlock with this file. Open Unlock and choose it there.",
  savedLabel: 'Saved',
  downloadAgain: 'download again',
  preparingPages: 'Compressing…',
  renderProgress: '{done}%',
  buildFailed: 'Could not compress this file',
  allSkipped: 'Nothing to download',
  downloadShort: 'Download',
  readyAnnouncement: 'Your compressed file is ready.',
  closeStrip: 'Close',
  handoffFailed: 'Could not hand the file over. Download it instead.',
  copyPresetLink: 'Copy a link set to {size}',
  copyPresetLinkDone: 'Link copied. Whoever opens it gets {size} already set.',
  copyPresetLinkManual: 'Copy this link:',
  handoffSign: 'Sign',
  handoffMerge: 'Merge',
  batchLabel: '{count} photos',
  batchLoaded: '{count} photos loaded.',
  batchWorking: 'Compressing {done} of {total}…',
  batchAllMet: 'All {total} photos are now {target} or less.',
  batchSomeMissed: '{met} of {total} photos are now {target} or less. The rest are as small as I could make them.',
  batchMetOf: '{met} of {total} photos are now {target} or less.',
  batchMissedOne: 'One is as small as I could make it.',
  batchMissedMany: '{count} are as small as I could make them.',
  batchFailedOne: "One couldn't be read.",
  batchFailedMany: "{count} couldn't be read.",
  batchRowWaiting: 'Waiting',
  batchRowWorking: 'Compressing…',
  batchRowMet: '{target} or less',
  batchRowKept: 'Already under {target}, kept as it was',
  batchRowMissed: 'Over {target}, the smallest I could make',
  batchRowFailed: "Couldn't read this one",
  batchRowTooLarge: 'Too large here. Try a smaller copy.',
  batchRowSave: 'Save',
  batchRowSaveLabel: 'Save {name}',
  batchRowOpenLabel: 'Compare {name}',
  batchBack: 'All {count} photos',
  batchTileKept: '{size} · unchanged',
  batchPosition: '{index} of {total}',
  batchPrevious: 'Previous photo',
  batchNext: 'Next photo',
  batchSharedSuccessfully: 'Compressed photos shared successfully.',
  batchSharingCanceled: 'Sharing canceled. Your compressed photos are still ready.',
  batchLeftOutPdfOne: 'Left out "{name}". Open a PDF on its own to compress it.',
  batchLeftOutPdfMany: 'Left out {count} PDFs. Open a PDF on its own to compress it.',
};

// Pairs with he/compress.yaml; reviewed by Claude 2026-12-25 (PDK-30), at Shlomi's request. Terminology follows the same SERP-derived vocabulary as that file
// ("כיווץ" as the lead term, "PDF" and file-size units left in Latin script,
// matching every incumbent on the Hebrew SERPs).
export const hebrewCompressMessages: CompressMessages = {
  dir: 'rtl',
  fileNameLabel: 'שם הקובץ שיישמר',
  skippedOne: 'דילגנו על "{name}" - זה לא קובץ PDF, JPG או PNG.',
  skippedMany: 'דילגנו על {count} קבצים - הם לא קבצי PDF, JPG או PNG.',
  levelHighDesc: 'הקובץ הקטן ביותר. תמונות וסריקות מוקטנות הכי הרבה.',
  levelMediumDesc: 'איזון טוב בין גודל לחדות ברוב המסמכים.',
  levelLowDesc: 'נגיעה עדינה. התמונות נשארות קרובות למקור.',
  targetDesc: 'כווצו לגודל קובץ מסוים, למשל למגבלת העלאה של 100KB.',
  targetSizeLabel: 'גודל בהתאמה אישית',
  levelPickerLabel: 'כמה לכווץ',
  levelHighShort: 'הכי קטן',
  levelMediumShort: 'מאוזן',
  levelLowShort: 'הכי חד',
  targetShort: 'גודל מדויק',
  percentSmaller: 'קטן ב-{percent}%',
  stripShareNote: 'התמונות הן {share} מה-PDF הזה, החלק שקטן.',
  stripShareLowNote: 'רוב ה-PDF הזה הוא טקסט. התמונות הן {share} ממנו.',
  compressing: 'מכווצים…',
  dropHint: 'גררו לכאן PDF או תמונה',
  compressionFailedTitle: 'הכיווץ נכשל.',
  tryAgain: 'לנסות שוב',
  compressionFailedBody: 'ייתכן שהקובץ מוגן בסיסמה או פגום. נסו קובץ PDF אחר.',
  originalSize: 'גודל מקורי',
  spaceSaved: 'נחסך',
  savedPercent: 'נחסכו {percent}%',
  closestAchievable: 'הגודל הקרוב ביותר שהושג: לא הצלחנו להגיע ל-{size} בלי להפוך את המסמך לבלתי קריא, אז זו התוצאה הקריאה הכי קטנה.',
  rasterizeNotice: 'שימו לב: הכיווץ הופך את עמודי ה-PDF לתמונות כדי להקטין את גודל הקובץ. קישורים מוטבעים וחיפוש/העתקת טקסט יהיו מושבתים במסמך המכווץ.',
  downloadLabel: 'הורדה',
  shareLabel: 'שיתוף',
  loaded: 'הקובץ "{name}" נטען.',
  starting: 'מתחילים בכיווץ ה-PDF...',
  complete: 'כיווץ ה-PDF הושלם. הקובץ שלכם מוכן.',
  failed: 'כיווץ ה-PDF נכשל.',
  sharedSuccessfully: 'ה-PDF המכווץ שותף.',
  sharingCanceled: 'השיתוף בוטל. ה-PDF המכווץ עדיין מוכן.',
  shareError: 'לא הצלחנו לפתוח את חלון השיתוף. נסו שוב.',
  imageCompressionFailedBody: 'ייתכן שהקובץ פגום או שזה סוג תמונה לא נתמך. נסו קובץ JPG או PNG אחר.',
  photoTooLargeTitle: 'התמונה הזו לא כווצה.',
  photoTooLargeBody: 'בגודל {size} פיקסלים, ייתכן שהיא גדולה מדי לדפדפן הזה. נסו עותק קטן יותר, או דפדפן אחר.',
  originalDimensions: 'מידות מקוריות',
  outputDimensions: 'מידות לאחר כיווץ',
  imageClosestAchievable: 'הגודל הקרוב ביותר שהושג: לא הצלחנו להגיע ל-{size} בתמונה הזו בלי להפוך אותה לבלתי שמישה, אז זו התוצאה הקטנה ביותר שנמצאה.',
  formatNotice: 'שימו לב: לאחר הכיווץ הפלט הוא JPEG. רקע שקוף בקובץ PNG יתמלא בלבן, וקידוד מחדש מוחק נתוני EXIF, כולל מיקום. צילום מסך או סריקה של טקסט עלולים להראות עיוותי JPEG גלויים, בעיקר בגודל יעד קטן.',
  passthroughNotice: 'הקובץ כבר קטן מהיעד, אז השארנו אותו כמו שהוא: אותו קובץ, אותו פורמט, בלי קידוד מחדש.',
  alreadySmallTitle: 'הקובץ כבר קטן ככל האפשר',
  lockedTitle: 'ה-PDF הזה נעול',
  unsupportedTitle: 'הקובץ נשאר כמו שהוא',
  underTargetTitle: 'כבר מתחת ליעד שלכם',
  imageUnderTargetTitle: 'כבר מתחת ליעד שלכם',
  alreadySmallNotice: 'כשהפכנו את העמודים לתמונות, ה-PDF יצא {raster}, יותר מה-{original} שלו עכשיו, אז לא היה מה להרוויח. השארנו את הקובץ המקורי כמו שהוא, כולל טקסט וקישורים.',
  alreadySmallTargetNotice: 'כשהפכנו את העמודים לתמונות, ה-PDF יצא {raster}, יותר מה-{original} שלו עכשיו, אז אי אפשר להגיע ל-{target} בדרך הזו. השארנו את הקובץ המקורי כמו שהוא, כולל טקסט וקישורים.',
  lessThanOnePercent: 'פחות מ-1%',
  asImagesSize: 'כתמונות',
  keptOriginal: 'אין, המקור נשמר',
  alreadySmallComplete: 'ה-PDF הזה כבר קטן ככל האפשר, אז הוא נשאר ללא שינוי.',
  flattenLabel: 'להפוך עמודים לתמונות',
  flattenHint: 'הגודל הקטן ביותר לסריקות. אי אפשר יהיה לסמן טקסט, קישורים יפסיקו לעבוד, וטקסט קטן ייראה פחות חד.',
  flattenHintNoText: 'הגודל הקטן ביותר לסריקות. פרטים קטנים ייראו פחות חדים.',
  slightGainTitle: 'קטן רק במעט',
  slightGainCompactNotice: 'התמונות ב-PDF הזה כבר היו קומפקטיות, אז הקטנה שלהן חסכה {saving}.',
  slightGainExtremeHint: '"הכי קטן" יכול להקטין עוד, אבל התמונות ייראו מטושטשות בהגדלה.',
  slightGainKeptNotice: 'רוב נתוני התמונה ב-PDF הזה שמורים בצורה שאנחנו לא יכולים לדחוס מחדש, אז הם נשארו כמו שהיו וזה חסך {saving}. הפיכת העמודים לתמונות, עם המתג למעלה, יכולה להקטין עוד.',
  imagesTargetMissedNotice: 'הקטנת התמונות הביאה את ה-PDF ל-{size}, מעל היעד של {target}. הפיכת העמודים לתמונות, עם המתג למעלה, יכולה להקטין עוד.',
  imagesNoImagesNotice: 'אין תמונות ב-PDF הזה, אז לא היה מה להקטין. הקובץ המקורי לא השתנה.',
  imagesNoGainNotice: 'התמונות ב-PDF הזה כבר קומפקטיות, אז הקטנה שלהן לא חסכה כלום. הקובץ המקורי לא השתנה.',
  imagesUnsupportedNotice: 'התמונות ב-PDF הזה שמורות בצורה שאנחנו לא יכולים לדחוס מחדש, אז שום דבר לא השתנה. אפשר עדיין להפוך את העמודים לתמונות, עם המתג למעלה.',
  imagesEncryptedNotice: 'ה-PDF הזה נעול, ולכן אי אפשר לדחוס כאן את התמונות שבו. הקובץ המקורי לא השתנה. אם יש לכם את הסיסמה, בטלו קודם את הנעילה ואז כווצו אותו.',
  imageLoaded: 'הקובץ "{name}" נטען.',
  imageComplete: 'כיווץ התמונה הושלם. הקובץ שלכם מוכן.',
  missedTarget: 'לא הגענו ליעד. מוצגת התוצאה הקטנה ביותר שנמצאה.',
  imageFailed: 'כיווץ התמונה נכשל.',
  imageSharedSuccessfully: 'התמונה המכווצת שותפה.',
  imageSharingCanceled: 'השיתוף בוטל. התמונה המכווצת עדיין מוכנה.',
  downloadDetailClosest: 'הגודל הקרוב ביותר: {size}',
  compareRendering: 'מעבדים את עמוד 1 להשוואה…',
  compareRenderFailed: 'לא הצלחנו להציג תצוגה מקדימה לקובץ הזה.',
  compareFullscreenLabel: 'מסך מלא',
  compareCloseLabel: 'סגירה',
  compareBeforeLabel: 'מקור',
  compareAfterLabel: 'מכווץ',
  // Not yet translated: the Hebrew edition rendered these in English before they moved here.
  comparePageAlt: '{label} - page 1',
  compareSliderLabel: 'Compare original and compressed page 1',
  compareCaptionImage: 'גררו כדי להשוות בין התמונה המקורית לתמונה המכווצת.',
  compareCaptionPdf: 'גררו כדי להשוות את עמוד 1 למקור.',
  compareCaptionPdfSingle: 'גררו כדי להשוות בין העמוד המקורי לעמוד המכווץ.',
  protectedNeedsPasswordTitle: 'לקובץ ה-PDF הזה יש סיסמה',
  protectedNeedsPasswordBody: 'הסרת הנעילה פותחת אותו במכשיר שלכם, ואז אפשר לכווץ אותו.',
  protectedUnlockIt: 'הסרת נעילה',
  protectedHandoffFailed: 'לא הצלחנו לפתוח את הקובץ בכלי הסרת הנעילה. פתחו את הכלי ובחרו אותו שם.',
  savedLabel: 'נשמר',
  downloadAgain: 'הורדה שוב',
  preparingPages: 'מכווצים…',
  renderProgress: '{done}%',
  buildFailed: 'לא הצלחנו לכווץ את הקובץ',
  allSkipped: 'אין מה להוריד',
  downloadShort: 'הורדה',
  readyAnnouncement: 'הקובץ המכווץ מוכן.',
  closeStrip: 'סגירה',
  handoffFailed: 'לא הצלחנו להעביר את הקובץ. הורידו אותו במקום.',
  copyPresetLink: 'העתקת קישור שמוגדר ל-{size}',
  copyPresetLinkDone: 'הקישור הועתק. מי שיפתח אותו יקבל {size} מוגדר מראש.',
  copyPresetLinkManual: 'אפשר להעתיק את הקישור:',
  handoffSign: 'חתימה',
  handoffMerge: 'איחוד',
  batchLabel: '{count} תמונות',
  batchLoaded: '{count} תמונות נטענו.',
  batchWorking: 'מכווצים {done} מתוך {total}…',
  batchAllMet: 'כל {total} התמונות עכשיו {target} או פחות.',
  batchSomeMissed: '{met} מתוך {total} התמונות עכשיו {target} או פחות. השאר קטנות ככל שהצלחנו.',
  batchMetOf: '{met} מתוך {total} התמונות עכשיו {target} או פחות.',
  batchMissedOne: 'אחת קטנה ככל שהצלחנו.',
  batchMissedMany: '{count} קטנות ככל שהצלחנו.',
  batchFailedOne: 'תמונה אחת לא הצלחנו לקרוא.',
  batchFailedMany: '{count} תמונות לא הצלחנו לקרוא.',
  batchRowWaiting: 'ממתינה',
  batchRowWorking: 'מכווצים…',
  batchRowMet: '{target} או פחות',
  batchRowKept: 'כבר מתחת ל-{target}, נשארה כמו שהיא',
  batchRowMissed: 'מעל {target}, הקטנה ביותר שהצלחנו',
  batchRowFailed: 'לא הצלחנו לקרוא את הקובץ הזה',
  batchRowTooLarge: 'גדולה מדי כאן. נסו עותק קטן יותר.',
  batchRowSave: 'שמירה',
  batchRowSaveLabel: 'שמירת {name}',
  batchRowOpenLabel: 'השוואה של {name}',
  batchBack: 'כל {count} התמונות',
  batchTileKept: '{size} · ללא שינוי',
  batchPosition: '{index} מתוך {total}',
  batchPrevious: 'התמונה הקודמת',
  batchNext: 'התמונה הבאה',
  batchSharedSuccessfully: 'התמונות המכווצות שותפו.',
  batchSharingCanceled: 'השיתוף בוטל. התמונות המכווצות עדיין מוכנות.',
  batchLeftOutPdfOne: 'השארנו בחוץ את "{name}". פתחו PDF לבד כדי לכווץ אותו.',
  batchLeftOutPdfMany: 'השארנו בחוץ {count} קבצי PDF. כדי לכווץ אותם, פתחו כל אחד לבד.',
};

// LOC-ID pilot: Indonesian UI catalogue, not yet reviewed by a native speaker.
// "Kompres" is the lead term; "PDF" and file-size units (KB, MB) stay as-is.
// Indonesian has no plural inflection, so One/Many pairs differ only by the count.
const indonesianCompressMessages: CompressMessages = {
  dir: 'ltr',
  fileNameLabel: 'Output file name',
  skippedOne: 'Melewati "{name}" - bukan file PDF, JPG, atau PNG.',
  skippedMany: 'Melewati {count} file - bukan file PDF, JPG, atau PNG.',
  levelHighDesc: 'Ukuran file terkecil. Foto dan hasil pindai diperkecil paling banyak.',
  levelMediumDesc: 'Keseimbangan ukuran dan kejernihan yang baik untuk kebanyakan dokumen.',
  levelLowDesc: 'Lebih ringan. Gambar tetap mendekati aslinya.',
  targetDesc: 'Kompres hingga ukuran file tertentu, misalnya untuk batas unggah 100KB.',
  targetSizeLabel: 'Ukuran target',
  levelPickerLabel: 'Seberapa kecil',
  levelHighShort: 'Terkecil',
  levelMediumShort: 'Seimbang',
  levelLowShort: 'Paling tajam',
  targetShort: 'Ukuran tepat',
  percentSmaller: '{percent}% lebih kecil',
  stripShareNote: 'Gambar mencakup {share} dari PDF ini, bagian yang bisa diperkecil.',
  stripShareLowNote: 'Sebagian besar PDF ini berupa teks. Gambar mencakup {share} darinya.',
  compressing: 'Mengompres…',
  dropHint: 'Letakkan PDF atau gambar di sini',
  compressionFailedTitle: 'Kompresi gagal.',
  tryAgain: 'Coba lagi',
  compressionFailedBody: 'File mungkin dilindungi kata sandi atau rusak. Silakan coba PDF lain.',
  originalSize: 'Ukuran Asli',
  spaceSaved: 'Ruang Dihemat',
  savedPercent: 'Hemat {percent}%',
  closestAchievable: 'Ukuran terdekat yang bisa dicapai: {size} tidak bisa dicapai tanpa membuat dokumen tidak terbaca, jadi ini hasil terkecil yang masih terbaca.',
  rasterizeNotice: 'Catatan: kompresi ini mengubah halaman PDF menjadi gambar agar ukuran file lebih kecil. Di dokumen hasilnya, tautan tidak berfungsi dan teks tidak bisa dipilih atau disalin.',
  downloadLabel: 'Unduh',
  shareLabel: 'Bagikan',
  loaded: 'File "{name}" dimuat.',
  starting: 'Memulai kompresi PDF...',
  complete: 'Kompresi PDF selesai. File Anda sudah siap.',
  failed: 'Kompresi PDF gagal.',
  sharedSuccessfully: 'PDF hasil kompresi berhasil dibagikan.',
  sharingCanceled: 'Berbagi dibatalkan. PDF hasil kompresi Anda masih siap.',
  shareError: 'Tidak dapat membuka lembar berbagi. Silakan coba lagi.',
  imageCompressionFailedBody: 'File mungkin rusak atau gambar yang tidak didukung. Silakan coba JPG atau PNG lain.',
  photoTooLargeTitle: 'Foto ini tidak berhasil dikompres.',
  photoTooLargeBody: 'Dengan ukuran {size} piksel, foto ini mungkin terlalu besar untuk browser ini. Coba salinan yang lebih kecil, atau browser lain.',
  originalDimensions: 'Dimensi Asli',
  outputDimensions: 'Dimensi Hasil',
  imageClosestAchievable: 'Ukuran terdekat yang bisa dicapai: {size} tidak bisa dicapai pada foto ini tanpa membuatnya tidak layak pakai, jadi ini hasil terkecil yang ditemukan.',
  formatNotice: 'Catatan: setelah dikompres, hasilnya berupa JPEG. Latar belakang PNG yang transparan diisi putih, dan penyandian ulang menghapus metadata EXIF, termasuk lokasi. Tangkapan layar atau hasil pindai teks bisa menampilkan artefak JPEG yang terlihat, terutama pada target kecil.',
  passthroughNotice: 'Sudah di bawah target, jadi file tidak diubah: file yang sama, format yang sama, tanpa penyandian ulang.',
  alreadySmallTitle: 'Sudah sekecil mungkin',
  lockedTitle: 'PDF ini terkunci',
  unsupportedTitle: 'Dibiarkan apa adanya',
  underTargetTitle: 'Sudah di bawah target Anda',
  imageUnderTargetTitle: 'Sudah di bawah target Anda',
  alreadySmallNotice: 'Setelah diubah menjadi gambar, PDF ini menjadi {raster}, lebih besar dari {original} yang sekarang, jadi tidak ada yang bisa dihemat. File asli Anda saya pertahankan apa adanya, termasuk teks dan tautan.',
  alreadySmallTargetNotice: 'Setelah diubah menjadi gambar, PDF ini menjadi {raster}, lebih besar dari {original} yang sekarang, jadi {target} tidak bisa dicapai dengan cara ini. File asli Anda saya pertahankan apa adanya, termasuk teks dan tautan.',
  lessThanOnePercent: 'kurang dari 1%',
  asImagesSize: 'Sebagai gambar',
  keptOriginal: 'Tidak ada, file asli dipertahankan',
  alreadySmallComplete: 'PDF ini sudah sekecil mungkin, jadi tidak diubah.',
  flattenLabel: 'Ubah halaman menjadi gambar',
  flattenHint: 'Ukuran terkecil untuk hasil pindai. Teks tidak bisa dipilih lagi, tautan berhenti berfungsi, dan teks kecil menjadi lebih lembut.',
  flattenHintNoText: 'Ukuran terkecil untuk hasil pindai. Detail kecil menjadi lebih lembut.',
  slightGainTitle: 'Hanya sedikit lebih kecil',
  slightGainCompactNotice: 'Gambar di PDF ini sudah ringkas, jadi memperkecilnya hanya menghemat {saving}.',
  slightGainExtremeHint: '"Terkecil" bisa lebih jauh, dan foto tampak buram saat diperbesar.',
  slightGainKeptNotice: 'Sebagian besar data gambar di PDF ini disimpan dengan cara yang tidak bisa saya kompres ulang, jadi tetap seperti semula dan ini menghemat {saving}. Mengubah halaman menjadi gambar, dengan tombol di atas, bisa menghasilkan ukuran lebih kecil.',
  imagesTargetMissedNotice: 'Memperkecil gambar membuat PDF ini menjadi {size}, di atas target {target} Anda. Mengubah halaman menjadi gambar, dengan tombol di atas, bisa menghasilkan ukuran lebih kecil.',
  imagesNoImagesNotice: 'Tidak ada gambar di PDF ini, jadi tidak ada yang bisa diperkecil. File asli Anda tidak berubah.',
  imagesNoGainNotice: 'Gambar di PDF ini sudah ringkas, jadi memperkecilnya tidak menghemat apa pun. File asli Anda tidak berubah.',
  imagesUnsupportedNotice: 'Gambar di PDF ini disimpan dengan cara yang tidak bisa saya kompres ulang, jadi tidak ada yang diubah. Mengubah halaman menjadi gambar tetap bisa dilakukan, dengan tombol di atas.',
  imagesEncryptedNotice: 'PDF ini terkunci, jadi gambarnya tidak bisa dikompres ulang di sini. File asli Anda tidak berubah. Jika Anda punya kata sandinya, buka kuncinya dulu, lalu kompres.',
  imageLoaded: 'File "{name}" dimuat.',
  imageComplete: 'Kompresi gambar selesai. File Anda sudah siap.',
  missedTarget: 'Target tidak tercapai. Menampilkan hasil terkecil yang ditemukan.',
  imageFailed: 'Kompresi gambar gagal.',
  imageSharedSuccessfully: 'Gambar hasil kompresi berhasil dibagikan.',
  imageSharingCanceled: 'Berbagi dibatalkan. Gambar hasil kompresi Anda masih siap.',
  downloadDetailClosest: 'terdekat yang bisa dicapai: {size}',
  compareRendering: 'Merender halaman 1 untuk perbandingan…',
  compareRenderFailed: 'Tidak dapat merender pratinjau untuk file ini.',
  compareFullscreenLabel: 'Layar penuh',
  compareCloseLabel: 'Tutup',
  compareBeforeLabel: 'Asli',
  compareAfterLabel: 'Terkompres',
  comparePageAlt: '{label} - halaman 1',
  compareSliderLabel: 'Bandingkan halaman 1 asli dan hasil kompresi',
  compareCaptionImage: 'Geser untuk membandingkan gambar asli dan gambar hasil kompresi.',
  compareCaptionPdf: 'Geser untuk membandingkan halaman 1 dengan aslinya.',
  compareCaptionPdfSingle: 'Geser untuk membandingkan halaman asli dan halaman hasil kompresi.',
  protectedNeedsPasswordTitle: 'PDF ini memiliki kata sandi',
  protectedNeedsPasswordBody: 'Buka Kunci membukanya di perangkat Anda, lalu Anda bisa mengompresnya.',
  protectedUnlockIt: 'Buka kuncinya',
  protectedHandoffFailed: 'File ini tidak bisa diteruskan ke Buka Kunci. Buka alat Buka Kunci dan pilih file di sana.',
  savedLabel: 'Tersimpan',
  downloadAgain: 'unduh lagi',
  preparingPages: 'Mengompres…',
  renderProgress: '{done}%',
  buildFailed: 'Tidak dapat mengompres file ini',
  allSkipped: 'Tidak ada yang diunduh',
  downloadShort: 'Unduh',
  readyAnnouncement: 'File hasil kompresi Anda sudah siap.',
  closeStrip: 'Tutup',
  handoffFailed: 'Tidak dapat mengalihkan file. Unduh saja.',
  copyPresetLink: 'Salin tautan dengan ukuran {size}',
  copyPresetLinkDone: 'Tautan disalin. Siapa pun yang membukanya langsung mendapat {size}.',
  copyPresetLinkManual: 'Salin tautan ini:',
  handoffSign: 'Tanda tangan',
  handoffMerge: 'Gabungkan',
  batchLabel: '{count} foto',
  batchLoaded: '{count} foto dimuat.',
  batchWorking: 'Mengompres {done} dari {total}…',
  batchAllMet: 'Semua {total} foto kini {target} atau kurang.',
  batchSomeMissed: '{met} dari {total} foto kini {target} atau kurang. Sisanya sudah sekecil yang bisa saya buat.',
  batchMetOf: '{met} dari {total} foto kini {target} atau kurang.',
  batchMissedOne: 'Satu foto sudah sekecil yang bisa saya buat.',
  batchMissedMany: '{count} foto sudah sekecil yang bisa saya buat.',
  batchFailedOne: 'Satu foto tidak bisa dibaca.',
  batchFailedMany: '{count} foto tidak bisa dibaca.',
  batchRowWaiting: 'Menunggu',
  batchRowWorking: 'Mengompres…',
  batchRowMet: '{target} atau kurang',
  batchRowKept: 'Sudah di bawah {target}, dibiarkan apa adanya',
  batchRowMissed: 'Di atas {target}, sekecil yang bisa saya buat',
  batchRowFailed: 'Foto ini tidak bisa dibaca',
  batchRowTooLarge: 'Terlalu besar di sini. Coba salinan yang lebih kecil.',
  batchRowSave: 'Simpan',
  batchRowSaveLabel: 'Simpan {name}',
  batchRowOpenLabel: 'Bandingkan {name}',
  batchBack: 'Semua {count} foto',
  batchTileKept: '{size} · tidak berubah',
  batchPosition: '{index} dari {total}',
  batchPrevious: 'Foto sebelumnya',
  batchNext: 'Foto berikutnya',
  batchSharedSuccessfully: 'Foto hasil kompresi berhasil dibagikan.',
  batchSharingCanceled: 'Berbagi dibatalkan. Foto hasil kompresi Anda masih siap.',
  batchLeftOutPdfOne: '"{name}" dilewati. Buka PDF secara terpisah untuk mengompresnya.',
  batchLeftOutPdfMany: '{count} PDF dilewati. Buka PDF secara terpisah untuk mengompresnya.',
};

const compressMessages: Partial<Record<DocumentationLocaleId, CompressMessages>> = {
  en: englishCompressMessages,
  he: hebrewCompressMessages,
  id: indonesianCompressMessages,
};

export function getCompressMessages(locale: DocumentationLocaleId): CompressMessages {
  return compressMessages[locale] ?? englishCompressMessages;
}
