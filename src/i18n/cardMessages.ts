/**
 * Localized copy for the two cross-link card grids a tool page renders:
 * ToolCrossLinks (the other eight tools, from src/data/tools.js's gridTitle /
 * gridDescription) and RelatedGuides (the guides that hang off this tool,
 * from src/data/contentPages.js's label / blurb).
 *
 * Kept here rather than in those two registries on purpose: tools.js is
 * client-imported (RecentFiles renders from it), so a translation bundle
 * there would ship to every visitor's browser, and contentPages.js is the
 * English registry a content file is cross-checked against. Same pattern as
 * documentationMessages.ts and the tools' messages.ts - one typed table per locale,
 * in the file the reviewer pass touches. A card whose slug has no entry here
 * falls back to its English copy; ToolCrossLinks / RelatedGuides say so with
 * the shell's `inEnglish` hint when the target has no edition in the locale.
 */
import type { DocumentationLocaleId } from './documentationLocales';

interface CardCopy {
  title: string;
  description: string;
}

const hebrewToolCards: Record<string, CardCopy> = {
  sign: {
    title: 'חתימה ומילוי PDF',
    description: 'הוסיפו טקסט, סימוני וי וחתימה לקובץ PDF בטלפון או במחשב. חינם, בלי הרשמה, בלי העלאה.',
  },
  redact: {
    title: 'טשטוש והשחרה',
    description: 'טשטשו מה שצריך ב-PDF, השחירו פרטים פרטיים או מחקו טקסט ותמונות. הקובץ נשאר במכשיר שלכם.',
  },
  merge: {
    title: 'איחוד PDF',
    description: 'אחדו כמה קבצי PDF למסמך אחד, בכל סדר, בלי הגבלת עמודים ובלי סימן מים.',
  },
  'pdf-to-image': {
    title: 'PDF לתמונה',
    description: 'המירו עמודי PDF לתמונות JPG או PNG באיכות גבוהה וברזולוציה מלאה, בלי סימן מים.',
  },
  'image-to-pdf': {
    title: 'תמונה ל-PDF',
    description: 'אחדו תמונות JPG או PNG לקובץ PDF אחד באיכות המקורית, בלי סימן מים.',
  },
  'highlight-pdf': {
    title: 'הדגשת PDF',
    description: 'סמנו שורות במרקר והוסיפו הערה ליד כל הדגשה, גם בדף סרוק.',
  },
  'scan-to-pdf': {
    title: 'סריקה ל-PDF',
    description: 'הפכו צילומים של דפים ל-PDF נקי: יישור כל דף, תאורה אחידה וקובץ קטן.',
  },
  split: {
    title: 'פיצול PDF',
    description: 'חלצו עמודים מסוימים או פצלו PDF לכמה קבצים, בלי הגבלת עמודים ובלי סימן מים.',
  },
  compress: {
    title: 'כיווץ PDF',
    description: 'הקטינו PDF לגודל יעד כמו 100KB, עם שליטה באיכות ובלי מכסה יומית.',
  },
  'compress-image': {
    title: 'כיווץ תמונה',
    description: 'הקטינו JPG או PNG לגודל יעד כמו 100KB, לאתרים שמגבילים את גודל התמונה בנפרד.',
  },
  unlock: {
    title: 'הגנה ופתיחה',
    description: 'הוסיפו סיסמה כדי להגן על PDF, או הסירו סיסמה שאתם מכירים.',
  },
  'organize-pdf': {
    title: 'עריכת עמודי PDF',
    description: 'הסירו, סובבו וסדרו מחדש עמודים, והוסיפו מספרי עמודים, הכול במעבר אחד.',
  },
};

const indonesianToolCards: Record<string, CardCopy> = {
  sign: {
    title: 'Tanda Tangan PDF',
    description: 'Tambahkan teks, tanda centang, dan tanda tangan ke PDF di ponsel atau komputer. Gratis, tanpa daftar, tanpa unggah.',
  },
  redact: {
    title: 'Blur PDF',
    description: 'Blur, hitamkan, atau hapus teks dan gambar pribadi dari PDF. File tetap di perangkat Anda.',
  },
  merge: {
    title: 'Gabung PDF',
    description: 'Gabungkan beberapa PDF menjadi satu dokumen, dalam urutan apa pun, tanpa batas halaman dan tanpa tanda air.',
  },
  'pdf-to-image': {
    title: 'PDF ke Gambar',
    description: 'Ubah halaman PDF menjadi gambar JPG atau PNG beresolusi penuh dan berkualitas tinggi, tanpa tanda air.',
  },
  'image-to-pdf': {
    title: 'Gambar ke PDF',
    description: 'Gabungkan gambar JPG atau PNG menjadi satu PDF dengan kualitas asli, tanpa tanda air.',
  },
  'highlight-pdf': {
    title: 'Sorot PDF',
    description: 'Tandai baris dengan stabilo dan tambahkan catatan di samping setiap sorotan, bahkan pada halaman hasil pindai.',
  },
  'scan-to-pdf': {
    title: 'Pindai ke PDF',
    description: 'Ubah foto halaman menjadi PDF yang rapi: setiap halaman diluruskan, pencahayaan merata, dan ukuran berkas kecil.',
  },
  split: {
    title: 'Pisah PDF',
    description: 'Ambil halaman tertentu atau pisahkan PDF menjadi beberapa berkas, tanpa batas halaman dan tanpa tanda air.',
  },
  compress: {
    title: 'Kompres PDF',
    description: 'Perkecil PDF hingga ukuran target seperti 100KB, dengan kendali kualitas dan tanpa kuota harian.',
  },
  'compress-image': {
    title: 'Kompres Gambar',
    description: 'Perkecil JPG atau PNG hingga ukuran target seperti 100KB, untuk situs yang membatasi ukuran gambar secara terpisah.',
  },
  unlock: {
    title: 'Proteksi dan Buka Kunci',
    description: 'Tambahkan kata sandi untuk melindungi PDF, atau hapus kata sandi yang Anda ketahui.',
  },
  'organize-pdf': {
    title: 'Edit Halaman PDF',
    description: 'Hapus, putar, dan susun ulang halaman, serta tambahkan nomor halaman, semuanya sekaligus.',
  },
};

const hebrewGuideCards: Record<string, CardCopy> = {
  'sign-pdf-no-signup': {
    title: 'חתימה בלי חשבון',
    description: 'בלי חשבון, בלי אימייל, בלי תקופת ניסיון שנגמרת.',
  },
  'install-pdf-app': {
    title: 'התקנה כאפליקציה',
    description: 'התקינו פעם אחת, וכל כלי כאן עובד גם בלי חיבור לאינטרנט.',
  },
  'offline-pdf-form-filler': {
    title: 'מילוי טופס בלי אינטרנט',
    description: 'בלי העלאה, וזה עובד גם על סריקות ועל PDF בלי שדות אמיתיים.',
  },
  'open-source-pdf-editor': {
    title: 'קוד פתוח ואיך לוודא זאת',
    description: 'רישיון MIT, ובדיקה של דקה שמוכיחה ששום דבר לא מועלה.',
  },
  'pdf-tools-without-uploading': {
    title: 'עבודה בלי להעלות קבצים',
    description: 'אילו פעולות לא שולחות את הקובץ לשום מקום, ובדיקה קצרה שמתאימה לכל אתר.',
  },
  'ilovepdf-smallpdf-alternative': {
    title: 'PDkef לעומת כלים אחרים',
    description: 'איפה שישה כלי PDF עובדים על הקובץ, ומתי כלי אחר מתאים יותר.',
  },
  'blur-vs-blackout-vs-delete-pdf': {
    title: 'טשטוש, השחרה או מחיקה?',
    description: 'מדריך חזותי לכל אפשרות, עם הסבר על השיטוח האוטומטי.',
  },
  'permanently-delete-text-from-pdf': {
    title: 'מחיקת טקסט ותמונות מ-PDF',
    description: 'הסירו רכיבים נבחרים, שמרו את שאר הטקסט, והכירו את המגבלות.',
  },
  'remove-camscanner-watermark-from-pdf': {
    title: 'הסרת סימן המים של CamScanner',
    description: 'הסירו את השורה "Scanned with CamScanner" בנגיעה, בטלפון או במחשב.',
  },
  'pdf-wont-compress-to-100kb': {
    title: 'למה 100KB לא מספיק',
    description: 'דוגמאות שנמדדו באמת: כמה עמודים נכנסים לפני שהטקסט מתטשטש.',
  },
  'academic-paper-reader': {
    title: 'קריאת מאמרים אקדמיים',
    description: 'מסמנים מאמר, כותבים הערה ליד הקטע, ומדפיסים אותו עם ההערות.',
  },
  'how-to-scan-a-document-to-pdf': {
    title: 'איך לסרוק מסמך ל-PDF',
    description: 'הסורקים המובנים באייפון, באנדרואיד ובמחשב, ומתי כדאי להשתמש בכלי הסריקה כאן.',
  },
  'photo-and-signature-size-for-forms': {
    title: 'גודל תמונה וחתימה לטפסים',
    description: 'מה קובע אם תמונה לפורטל תתקבל, ומה הכלי הזה לא עושה.',
  },
  'how-to-sign-a-pdf-on-windows': {
    title: 'Windows',
    description: 'חתימה על PDF בלי להדפיס ולסרוק.',
  },
  'how-to-sign-a-pdf-on-mac': {
    title: 'Mac',
    description: 'מה Preview מכסה, ואיפה זה נגמר.',
  },
  'how-to-sign-a-pdf-on-iphone': {
    title: 'iPhone',
    description: 'מה Markup מכסה, ואיפה זה נגמר.',
  },
  'how-to-sign-a-pdf-on-android': {
    title: 'Android',
    description: 'חתימה על PDF באנדרואיד בלי להתקין אפליקציה.',
  },
  'how-to-open-a-pdf-from-google-drive': {
    title: 'פתיחת PDF מ-Google Drive',
    description: '"פתיחה באמצעות" ב-Drive, או בוחר הקבצים של המכשיר. הקובץ עובר למכשיר שלכם ולשום מקום אחר.',
  },
  'sign-pdf-in-your-language': {
    title: 'חתימה בשפה שלכם',
    description: 'איזה גופן מצייר איזו שפה, לפי קבצי הגופן בפועל.',
  },
};

const indonesianGuideCards: Record<string, CardCopy> = {
  'sign-pdf-no-signup': {
    title: 'Tanda tangan tanpa akun',
    description: 'Tanpa akun, tanpa email, tanpa masa percobaan yang habis.',
  },
  'install-pdf-app': {
    title: 'Memasang sebagai aplikasi',
    description: 'Pasang sekali, dan setiap alat yang pernah Anda buka tetap berfungsi tanpa koneksi.',
  },
  'offline-pdf-form-filler': {
    title: 'Mengisi formulir tanpa internet',
    description: 'Tanpa unggah, dan bisa dipakai untuk hasil pindai dan PDF tanpa kolom isian.',
  },
  'open-source-pdf-editor': {
    title: 'Sumber terbuka dan cara memeriksanya',
    description: 'Lisensi MIT, ditambah uji satu menit yang membuktikan tidak ada yang diunggah.',
  },
  'pdf-tools-without-uploading': {
    title: 'Bekerja tanpa mengunggah',
    description: 'Tugas yang tidak pernah mengirim file Anda, dan cara singkat memeriksa situs apa pun.',
  },
  'ilovepdf-smallpdf-alternative': {
    title: 'Perbandingan PDkef',
    description: 'Di mana enam alat PDF mengolah file Anda, dan kapan alat lain lebih cocok.',
  },
  'blur-vs-blackout-vs-delete-pdf': {
    title: 'Buramkan, hitamkan, atau hapus?',
    description: 'Panduan bergambar untuk tiap pilihan, dan arti menyimpan halaman sebagai gambar.',
  },
  'permanently-delete-text-from-pdf': {
    title: 'Hapus teks dan gambar dari PDF',
    description: 'Hapus teks atau gambar, dan sisa halaman tetap bisa dipilih.',
  },
  'remove-camscanner-watermark-from-pdf': {
    title: 'Hapus tanda air CamScanner',
    description: 'Hilangkan baris "Scanned with CamScanner" dengan sekali ketuk, di ponsel atau komputer.',
  },
  'pdf-wont-compress-to-100kb': {
    title: 'Kenapa 100KB tidak muat',
    description: 'Contoh yang benar-benar diukur: berapa halaman yang muat sebelum teks mulai buram.',
  },
  'photo-and-signature-size-for-forms': {
    title: 'Batas ukuran foto dan tanda tangan',
    description: 'Apa yang menentukan foto diterima portal, dan apa yang tidak dilakukan alat ini.',
  },
  'how-to-scan-a-document-to-pdf': {
    title: 'Memindai dokumen ke PDF',
    description: 'Cara bawaan di iPhone, Android, Windows, dan Mac, dan kapan foto lebih mudah.',
  },
  'sign-pdf-in-your-language': {
    title: 'Tanda tangan dalam bahasa Anda',
    description: 'Font mana yang menggambar bahasa mana, dibuat dari file font yang sebenarnya.',
  },
  'academic-paper-reader': {
    title: 'Membaca makalah akademik',
    description: 'Sorot makalah, beri komentar di samping bagiannya, dan cetak beserta catatan Anda.',
  },
  'how-to-open-a-pdf-from-google-drive': {
    title: 'Buka PDF dari Google Drive',
    description: 'Menu Buka dengan di Drive, atau pemilih file perangkat Anda. File hanya pindah ke perangkat Anda.',
  },
  'how-to-sign-a-pdf-on-windows': {
    title: 'Windows',
    description: 'Tanda tangani PDF tanpa mencetak dan memindainya.',
  },
  'how-to-sign-a-pdf-on-mac': {
    title: 'Mac',
    description: 'Apa yang bisa dilakukan Preview, dan di mana batasnya.',
  },
  'how-to-sign-a-pdf-on-iphone': {
    title: 'iPhone',
    description: 'Apa yang bisa dilakukan Markup, dan di mana batasnya.',
  },
  'how-to-sign-a-pdf-on-android': {
    title: 'Android',
    description: 'Tanda tangani PDF di Android tanpa memasang aplikasi.',
  },
};

const toolCards: Partial<Record<DocumentationLocaleId, Record<string, CardCopy>>> = { he: hebrewToolCards, id: indonesianToolCards };
const guideCards: Partial<Record<DocumentationLocaleId, Record<string, CardCopy>>> = { he: hebrewGuideCards, id: indonesianGuideCards };

export function getToolCardCopy(locale: string, slug: string): CardCopy | undefined {
  return toolCards[locale as DocumentationLocaleId]?.[slug];
}

export function getGuideCardCopy(locale: string, pageId: string): CardCopy | undefined {
  return guideCards[locale as DocumentationLocaleId]?.[pageId];
}
