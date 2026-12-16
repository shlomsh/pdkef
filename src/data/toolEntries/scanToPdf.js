import { ScanLine } from 'lucide-preact';

export const scanToPdfEntry = {
  slug: 'scan-to-pdf',
  href: '/scan-to-pdf/',
  icon: ScanLine,
  gridDescription:
    'Turn photos of paper into a clean PDF: straighten each page, even out the light, keep it small.',
  sitemapPriority: '0.9',
  sitemapChangefreq: 'monthly',
  seoTitle: 'Scan to PDF Online Free - Scan Documents with Your Phone | PDkef',
  seoDescription:
    'Scan documents to PDF with your phone camera or photos you already have. Straighten pages, clean them up, pick A4 or Letter and a size limit. Free, no upload.',
  schemaName: 'PDkef - Scan to PDF',
  toolName: 'Scan to PDF',
  h1: 'Scan to PDF Online Free: Scan Documents with Your Phone',
  h1Name: 'Scan to PDF',
  subhead:
    'Point your phone at a page and it is taken by itself, straightened and cleaned up. Turn the page for the next one, then share the PDF or download it. Photos you already have and scanned PDFs work too, and they all stay on your device.',
  ariaLabel: 'Scan to PDF tool',
  aboutHeading: 'How to scan a document to PDF with your phone',
  aboutLead:
    'Hold your phone over each page, check the pages, and share or download one PDF. The straightening and cleanup run in your browser, so a passport page or a signed form never leaves your phone.',
  freeNoteLead:
    'Scan as many pages as you like, with no account and no watermark. When an upload form caps files at 1 MB, set a size limit and the quality steps down until the PDF fits. For the scanners built into iPhone and Android, see <a class="font-medium text-[var(--color-primary-text)]" href="/how-to-scan-a-document-to-pdf/">how to scan a document to PDF</a>.',
  aboutSketch: 'grid',
  aboutIconPos: 'tl',
  faqSketch: 'rings',
  faqIconPos: 'br',
  steps: [
    { title: 'Scan your pages', text: 'On a phone, tap Start scanning and hold it over a page. The page is taken once it is steady and sharp, then turn to the next one. You can also choose photos you already have, or a PDF.' },
    { title: 'Check each page', text: 'Every page is found, turned upright and flattened, and Document gives crisp black text on white. Tap a page to fix its edges, turn it, change its look or retake it.' },
    { title: 'Share or download', text: "Pick A4, Letter or each scan's own size and an optional size limit. The final size shows before you share or download, and Sign, Highlight or Redact can take the PDF from there." },
  ],
  faq: [
    { question: 'Is Scan to PDF free?', answer: 'Yes. Like every tool on PDkef, it is free with no signup, no watermark and no page limit.' },
    { question: 'Are my photos uploaded?', answer: 'No. The corners, the straightening, the cleanup and the PDF itself are all made in your browser. Your photos and PDFs never leave your device, and there is no processing server.' },
    { question: 'Can I scan with my phone camera?', answer: "Yes. On a phone, Start scanning opens the camera right in the page and takes each page by itself once it is steady and sharp. Turn Auto off and the shutter takes a page when you tap it. If the camera cannot run in the page, your phone's own camera takes each page as a photo instead. You can also pick photos you already took, JPG and PNG files on a computer, or a PDF." },
    { question: 'How do I straighten a crooked page?', answer: "Scan finds the page's edges, flattens the page and turns it upright for you. If an edge is off, open the page, tap Edges and drag a corner onto the page's real corner. Left and Right turn a page that came out the wrong way round." },
    { question: 'Can I clean up a scanned PDF?', answer: 'Yes. Drop it in and each sheet becomes pages, turned upright. A two-page book spread is split at the spine, and when Scan is not sure, it asks on that page.' },
    { question: 'What does the Document look do?', answer: 'It evens out shadows and uneven light, then turns the page into dark text on a white background, which reads well and keeps the file small. Original keeps the colours and Grayscale drops them.' },
    { question: 'Can I keep the PDF under 1 MB?', answer: 'Yes. Choose a size limit and the image quality, and then the resolution, steps down until the whole PDF is under it. The final size is shown before you download, and if a long scan cannot get that small, it tells you so.' },
    { question: 'What page size will the PDF be?', answer: 'Fit keeps each page the size of its scan. A4 and Letter put every page on that paper size, turned to match the scan, so it prints at the size people expect.' },
    { question: 'Can I send the scan to WhatsApp?', answer: "Yes. On a phone, Share opens your phone's share sheet with the PDF itself, so it goes straight to WhatsApp, an email or a chat." },
    { question: 'Can I sign or black out the scan afterwards?', answer: 'Yes. Once the PDF is ready, Sign, Highlight and Redact each take it with one tap, with no need to download it and open it again.' },
  ],
  examples: {
    heading: 'What you get',
    lead: 'Every picture here was made by Scan to PDF from one sample photo, in a browser, the same way it runs for you.',
    figures: [
      {
        kind: 'compare',
        beforeSrc: '/images/scan-guide/photo.jpg',
        afterSrc: '/images/scan-guide/scan.jpg',
        beforeLabel: 'Photo',
        afterLabel: 'Scan',
        alt: 'A form photographed at an angle on a dark table, and the flat, even page Scan to PDF made from it',
        width: 900,
        height: 1200,
        caption: 'Four corners and the Document look turn a page photographed at an angle into a flat, even scan.',
      },
      {
        kind: 'row',
        heading: 'Three looks',
        caption: 'Original keeps the colours, Grayscale drops them, and Document evens out the light for dark text on white.',
        items: [
          { src: '/images/scan-guide/look-original.jpg', label: 'Original', width: 600, height: 800, alt: 'The scanned page in its original colours' },
          { src: '/images/scan-guide/look-grayscale.jpg', label: 'Grayscale', width: 600, height: 800, alt: 'The same page in shades of gray' },
          { src: '/images/scan-guide/look-document.jpg', label: 'Document', width: 600, height: 800, alt: 'The same page with even light, dark text on a white background' },
        ],
      },
      {
        kind: 'row',
        heading: 'Page size',
        caption: "Fit keeps the scan's own shape. A4 and Letter lay it on that paper, turned to match.",
        items: [
          { src: '/images/scan-guide/size-fit.jpg', label: 'Fit', width: 600, height: 800, alt: 'The scan as a page with exactly its own shape' },
          { src: '/images/scan-guide/size-a4.jpg', label: 'A4', width: 600, height: 800, alt: 'The scan laid on an A4 page' },
          { src: '/images/scan-guide/size-letter.jpg', label: 'Letter', width: 600, height: 800, alt: 'The scan laid on a Letter page' },
        ],
      },
      {
        kind: 'row',
        heading: 'Size limit',
        caption: 'The same words at full size. Under a 500 KB limit the text stays readable.',
        items: [
          { src: '/images/scan-guide/limit-none.jpg', label: 'No limit', width: 600, height: 400, alt: 'The signature line of the sample form at full size, from the PDF made with no size limit' },
          { src: '/images/scan-guide/limit-500kb.jpg', label: 'Under 500 KB', width: 600, height: 400, alt: 'The same signature line from the PDF made under a 500 KB limit, still sharp and readable' },
        ],
      },
    ],
  },
};
