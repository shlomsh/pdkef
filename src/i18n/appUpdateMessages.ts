/**
 * MEM-10: the four strings of the update line (`AppUpdateLine.astro`). They
 * live in the static markup, never in the registration script, so the line
 * costs no JavaScript to localize. English for every locale but Hebrew and Indonesian. `critical` is MEM-13's forced update, the
 * same line in its force variant.
 */
export interface AppUpdateMessages {
  waiting: string;
  blocked: string;
  critical: string;
  dismiss: string;
  /** Offline, on a tool page that was never opened online. */
  notSavedOfflineTitle: string;
  notSavedOffline: string;
}

const english: AppUpdateMessages = {
  waiting: "A new version is ready. It loads once you're done in your other PDkef tab.",
  blocked: 'A new version is ready. Close your other PDkef tabs to load it.',
  critical: 'An important fix for PDkef is ready. This page reloads in a moment.',
  dismiss: 'Hide until the next page',
  notSavedOfflineTitle: "This tool isn't saved for offline yet",
  notSavedOffline: "Each tool is saved on your device the first time you open it, which keeps PDkef light. Open this one once while you're online and it will work offline from then on.",
};

const hebrew: AppUpdateMessages = {
  waiting: 'גרסה חדשה מוכנה. היא תיטען כשתסיימו בלשונית האחרת של PDkef.',
  blocked: 'גרסה חדשה מוכנה. סגרו את שאר הלשוניות של PDkef כדי לטעון אותה.',
  critical: 'תיקון חשוב ל-PDkef מוכן. העמוד הזה ייטען מחדש בעוד רגע.',
  dismiss: 'הסתרה עד העמוד הבא',
  notSavedOfflineTitle: 'הכלי הזה עדיין לא שמור לשימוש בלי אינטרנט',
  notSavedOffline: 'כל כלי נשמר במכשיר שלכם בפעם הראשונה שפותחים אותו, וכך PDkef נשאר קל. פתחו את הכלי הזה פעם אחת כשיש חיבור, ומאז הוא יעבוד גם בלי.',
};

const indonesian: AppUpdateMessages = {
  waiting: 'Versi baru sudah siap. Versi ini dimuat setelah Anda selesai di tab PDkef yang lain.',
  blocked: 'Versi baru sudah siap. Tutup tab PDkef lainnya untuk memuatnya.',
  critical: 'Perbaikan penting untuk PDkef sudah siap. Halaman ini akan dimuat ulang sebentar lagi.',
  dismiss: 'Sembunyikan sampai halaman berikutnya',
  notSavedOfflineTitle: 'Alat ini belum tersimpan untuk dipakai tanpa internet',
  notSavedOffline: 'Setiap alat disimpan di perangkat Anda saat pertama kali dibuka, supaya PDkef tetap ringan. Buka alat ini sekali saat sedang online, dan sejak itu alat ini juga berfungsi tanpa internet.',
};

export function getAppUpdateMessages(lang: string): AppUpdateMessages {
  const code = lang.toLowerCase();
  if (code.startsWith('he')) return hebrew;
  if (code === 'id' || code.startsWith('id-')) return indonesian;
  return english;
}
