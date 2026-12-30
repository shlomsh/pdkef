/** The words of the private feedback (PDK-299): the invitation, the way in from an error, the form and the thank you. */
const englishFeedbackMessages = {
  /** By the moment it opens at (`FeedbackMomentName`). */
  invite: {
    leaving: { title: "We're sorry this hasn't been useful so far", body: 'PDkef is free and open source. If you have a moment, a few words about what was missing would really help you and others.' },
    error: { title: "We're sorry, this keeps going wrong", body: "That's frustrating, and we would like to get it working for you. We've already filled in the technical details, so telling us takes a moment." },
  },
  /** A tool's own Feedback button. */
  button: 'Feedback',
  buttonTitle: "Tell the team what's not working, or what you would like to see",
  inviteOpen: 'Tell the team',
  inviteBrowsing: "I'm just browsing",
  errorLead: 'We would like to get this working for you.',
  errorOpen: 'Tell the team what happened',
  /** Under a copy Redact held back: the check itself may be wrong. */
  held: 'Does this look like a mistake? Tell the team',
  titles: { problem: 'Help us make this right', idea: 'What would you like to see?', thought: 'What could be better?' },
  intro: {
    problem: "We're sorry, that's frustrating. We've filled in the technical details for you, so you can just press Send, or tell us how it felt.",
    idea: "We'd love to hear it. PDkef is free and open source, and it grows from what people tell us.",
    thought: "Something didn't feel right? Please tell us just the way it felt. We're a small, free and open source tool, and this is how it gets better.",
  },
  kindLabel: 'What is it about?',
  kinds: { problem: 'A problem', idea: 'An idea', thought: 'Something else' },
  label: {
    problem: 'What were you trying to do? (optional)',
    idea: 'Your idea',
    thought: 'In your own words',
  },
  errorLog: 'Error log',
  activityLog: 'Activity log',
  logNote: 'This log is sent with your message. Your file, its name and anything written in it are never part of it.',
  promise: "A real person reads every single message, and we're grateful for each one.",
  private: 'It goes only to pdkef.com, is not shared with anyone, and never appears on the site. No account, no name.',
  notSent: "It didn't go through. Your words are still here, so please try again once you're online.",
  notNow: 'Not now',
  send: 'Send to the team',
  thanksTitle: 'Thank you for taking the time',
  thanksProblem: "A real person on our team will read this, and we'll look into it. Please come back and try again tomorrow.",
  thanksOther: "A real person on our team will read this. It helps make PDkef better for you, and for the next person.",
  done: 'Done',
  close: 'Close',
};

type FeedbackMessages = typeof englishFeedbackMessages;

const hebrewFeedbackMessages: FeedbackMessages = {
  invite: {
    leaving: { title: 'מצטערים שזה עדיין לא עזר לכם', body: 'PDkef חינמי ובקוד פתוח. אם יש לכם רגע, כמה מילים על מה שהיה חסר יעזרו מאוד לכם ולאחרים.' },
    error: { title: 'מצטערים, זה שוב לא הצליח', body: 'זה מתסכל, ונשמח לסדר את זה בשבילכם. כבר מילאנו את הפרטים הטכניים, אז לספר לנו לוקח רגע.' },
  },
  button: 'משוב',
  buttonTitle: 'לספר לצוות מה לא עובד, או מה הייתם רוצים לראות',
  inviteOpen: 'לספר לצוות',
  inviteBrowsing: 'רק מסתכלים',
  errorLead: 'נשמח לסדר את זה בשבילכם.',
  errorOpen: 'לספר לצוות מה קרה',
  held: 'נראה לכם שזו טעות? ספרו לצוות',
  titles: { problem: 'עזרו לנו לתקן את זה', idea: 'מה הייתם רוצים לראות?', thought: 'מה יכול להיות טוב יותר?' },
  intro: {
    problem: 'אנחנו מצטערים, זה מתסכל. כבר מילאנו את הפרטים הטכניים, אז אפשר פשוט ללחוץ על שליחה, או לספר לנו איך זה הרגיש.',
    idea: 'נשמח לשמוע. PDkef חינמי ובקוד פתוח, והוא גדל ממה שאנשים מספרים לנו.',
    thought: 'משהו לא הרגיש נכון? ספרו לנו בדיוק כמו שזה הרגיש. אנחנו כלי קטן, חינמי ובקוד פתוח, וככה הוא משתפר.',
  },
  kindLabel: 'על מה מדובר?',
  kinds: { problem: 'בעיה', idea: 'רעיון', thought: 'משהו אחר' },
  label: { problem: 'מה ניסיתם לעשות? (לא חובה)', idea: 'הרעיון שלכם', thought: 'במילים שלכם' },
  errorLog: 'יומן שגיאות',
  activityLog: 'יומן פעולות',
  logNote: 'היומן נשלח עם ההודעה. הקובץ שלכם, השם שלו ומה שכתוב בו אף פעם לא חלק ממנו.',
  promise: 'אדם אמיתי קורא כל הודעה, ואנחנו מודים על כל אחת.',
  private: 'זה נשלח רק אל pdkef.com, לא משותף עם אף אחד ולא מופיע באתר. בלי חשבון ובלי שם.',
  notSent: 'זה לא נשלח. המילים שלכם עדיין כאן, אז נסו שוב כשיהיה חיבור לאינטרנט.',
  notNow: 'לא עכשיו',
  send: 'שליחה לצוות',
  thanksTitle: 'תודה שהקדשתם זמן',
  thanksProblem: 'אדם אמיתי בצוות שלנו יקרא את זה, ונבדוק מה קרה. נשמח אם תחזרו ותנסו שוב מחר.',
  thanksOther: 'אדם אמיתי בצוות שלנו יקרא את זה. זה עוזר לשפר את PDkef בשבילכם ובשביל מי שיבוא אחריכם.',
  done: 'סיום',
  close: 'סגירה',
};

const indonesianFeedbackMessages: FeedbackMessages = {
  invite: {
    leaving: { title: 'Maaf, ini belum membantu Anda', body: 'PDkef gratis dan open source. Jika ada waktu, beberapa kata tentang apa yang kurang akan sangat membantu Anda dan orang lain.' },
    error: { title: 'Maaf, ini terus gagal', body: 'Pasti menjengkelkan, dan kami ingin ini berhasil untuk Anda. Detail teknisnya sudah kami isi, jadi memberi tahu kami hanya butuh sebentar.' },
  },
  button: 'Masukan',
  buttonTitle: 'Beri tahu tim apa yang tidak berfungsi, atau apa yang ingin Anda lihat',
  inviteOpen: 'Beri tahu tim',
  inviteBrowsing: 'Hanya melihat-lihat',
  errorLead: 'Kami ingin ini berhasil untuk Anda.',
  errorOpen: 'Beri tahu tim apa yang terjadi',
  held: 'Menurut Anda ini keliru? Beri tahu tim',
  titles: { problem: 'Bantu kami memperbaikinya', idea: 'Apa yang ingin Anda lihat?', thought: 'Apa yang bisa lebih baik?' },
  intro: {
    problem: 'Kami minta maaf, ini pasti menjengkelkan. Detail teknisnya sudah kami isi, jadi Anda cukup menekan Kirim, atau ceritakan bagaimana rasanya.',
    idea: 'Kami senang mendengarnya. PDkef gratis dan open source, dan berkembang dari cerita para penggunanya.',
    thought: 'Ada yang terasa kurang pas? Ceritakan saja apa adanya. Kami alat kecil yang gratis dan open source, dan beginilah PDkef menjadi lebih baik.',
  },
  kindLabel: 'Tentang apa ini?',
  kinds: { problem: 'Masalah', idea: 'Ide', thought: 'Hal lain' },
  label: { problem: 'Apa yang ingin Anda lakukan? (opsional)', idea: 'Ide Anda', thought: 'Dengan kata-kata Anda sendiri' },
  errorLog: 'Log kesalahan',
  activityLog: 'Log aktivitas',
  logNote: 'Log ini dikirim bersama pesan Anda. File Anda, namanya, dan isi tulisannya tidak pernah termasuk di dalamnya.',
  promise: 'Setiap pesan dibaca oleh orang sungguhan, dan kami berterima kasih untuk setiap pesan.',
  private: 'Pesan ini hanya dikirim ke pdkef.com, tidak dibagikan kepada siapa pun, dan tidak pernah tampil di situs. Tanpa akun, tanpa nama.',
  notSent: 'Pesan belum terkirim. Kata-kata Anda masih ada di sini, jadi silakan coba lagi saat Anda online.',
  notNow: 'Nanti saja',
  send: 'Kirim ke tim',
  thanksTitle: 'Terima kasih atas waktu Anda',
  thanksProblem: 'Seseorang di tim kami akan membaca ini, dan kami akan memeriksanya. Silakan kembali dan coba lagi besok.',
  thanksOther: 'Seseorang di tim kami akan membaca ini. Ini membantu membuat PDkef lebih baik untuk Anda dan orang berikutnya.',
  done: 'Selesai',
  close: 'Tutup',
};

const byLanguage: Record<string, FeedbackMessages> = { he: hebrewFeedbackMessages, id: indonesianFeedbackMessages };
/** The page's own language, or English where the form is not translated. Nothing here is drawn before the page is live. */
export const feedbackWords = (): FeedbackMessages => byLanguage[document.documentElement.lang] ?? englishFeedbackMessages;
