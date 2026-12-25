import { BookOpen } from 'lucide-preact';

// SEO-69: Scan to PDF's own island, on a page for people photographing an open book. The island is the
// same; the page answers "how to scan a book". Every claim here is checked against src/tools/scan.
export const scanBookToPdfEntry = {
  slug: 'scan-book-to-pdf',
  href: '/scan-book-to-pdf/',
  variantOf: 'scan-to-pdf',
  icon: BookOpen,
  gridDescription: 'Photograph an open book with your phone and get one PDF, two pages per photo, each page straightened.',
  sitemapPriority: '0.8',
  sitemapChangefreq: 'monthly',
  seoTitle: 'Scan a Book to PDF with Your Phone - Free, No App | PDkef',
  seoDescription:
    'Scan a book to PDF with your phone camera. Photograph the open book, two pages at a time, and each spread becomes two straight, clean pages. Free, no upload.',
  schemaName: 'PDkef - Scan a Book to PDF',
  toolName: 'Scan a Book to PDF',
  h1: 'Scan a Book to PDF with Your Phone',
  h1Name: 'Scan a Book to PDF',
  subhead:
    'Photograph the open book, two pages at a time. Scan finds the line between them and offers to make two pages, each one straightened and cleaned up. It all happens in your browser, so the book stays on your phone.',
  ariaLabel: 'Scan a book to PDF tool',
  aboutHeading: 'How to scan a book to PDF with your phone',
  aboutLead:
    'Lay the book open on a table, hold your phone over both pages and take one photo per spread. When Scan sees the line between the two pages clearly, it offers to split the photo, and you choose. A cover or a single page stays one page. Then share or download one PDF.',
  freeNoteLead:
    'Scan as many pages as you like, with no account and no watermark. This is the same tool as <a class="font-medium text-[var(--color-primary-text)]" href="/scan-to-pdf/">Scan to PDF</a>, which also takes forms, receipts and letters. If you would rather keep it on your home screen like an app, see <a class="font-medium text-[var(--color-primary-text)]" href="/install-pdf-app/">how to install PDkef</a>.',
  aboutSketch: 'grid',
  aboutIconPos: 'tr',
  faqSketch: 'rings',
  faqIconPos: 'bl',
  steps: [
    { title: 'Photograph each spread', text: 'Hold the phone sideways over the open book so both pages fill the picture, and take one photo per spread. Photos you already took, and a scanned PDF of a book, work too.' },
    { title: 'Two pages or one', text: 'When the line between the pages is clear, the page says "One page or two?". Tap it, move the line if it needs it, and choose. For any other photo, Two pages under it lets you place the line yourself.' },
    { title: 'Share or download', text: 'Every page is straightened and turned upright, and the Document look gives dark text on white. Pick A4, Letter or each page\'s own size and an optional size limit, then share or download the PDF.' },
  ],
  faq: [
    { question: 'How do I scan a book with my phone?', answer: 'Open this page on your phone, tap Start scanning and hold the phone over the open book. Take one photo per spread, then check the pages and share or download the PDF. There is nothing to install.' },
    { question: 'Does it split the two pages of a spread?', answer: 'Yes. When Scan sees a clear line between the two pages, it asks "One page or two?" on that page, with the line already in place. Choose Two pages and each half becomes its own straightened page. You can drag either end of the line first.' },
    { question: 'What about the cover, or a photo of a single page?', answer: 'A photo with no line between two pages stays one page, so a cover, a title page or one page shot on its own goes into the PDF as it is.' },
    { question: 'What if it does not offer to split a spread?', answer: 'Open the page and tap Two pages. A line appears where you can drag it into the gap between the pages, and the photo is split along it.' },
    { question: 'Can I split two documents photographed together?', answer: 'Yes. Two passports, two receipts or two ID cards on one photo can be split the same way. On a photo taller than it is wide, with the documents one above the other, the line runs across instead of down.' },
    { question: 'What order do the pages come out in?', answer: 'Left page first. For a book read from right to left, like Hebrew or Arabic, Scan looks at which side the short last lines of its paragraphs sit against and puts the right page first.' },
    { question: 'Are my photos uploaded?', answer: 'No. Finding the pages, splitting them, straightening and cleaning them up and making the PDF all happen in your browser. The photos never leave your phone.' },
    { question: 'Is it free?', answer: 'Yes. Like every tool on PDkef, it is free, with no signup, no watermark and no page limit.' },
  ],
};
