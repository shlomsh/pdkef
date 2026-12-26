// Single source of truth for every PDF tool in the suite.
//
// This one array feeds: the home-page tool grid + hero card (index.astro), each
// tool page (via ToolPageLayout.astro, keyed by slug), and the generated
// sitemap (src/pages/sitemap.xml.js). Add or change a tool here and all three
// stay in sync. The interactive island component is intentionally NOT stored
// here - each tool page imports its own island so the home grid never pulls in
// island code it does not render.
//
// Order = SEO priority (search volume x winnability x client-side fit); the
// highest-opportunity tools surface first on the home page.
//
// `accent` (optional) tints that tool's home-grid tile. It lives here, on the
// tool, rather than as a :first-child/:last-child rule in index.astro, because
// the positional version silently re-pointed the highlight at whatever tool
// happened to be last whenever this array was reordered. Two levels only, both
// from the existing palette, so the grid keeps one accent color:
//   'primary' - the flagship; mirrors the big dropzone CTA, which opens /sign.
//   'soft'    - the one we're deliberately pushing.
import { highlightPdfEntry } from './toolEntries/highlightPdf.js';
import { redactEntry } from './toolEntries/redact.js';
import { scanToPdfEntry } from './toolEntries/scanToPdf.js';
import { signEntry } from './toolEntries/sign.js';
import { labelOf } from '#lib/app/toolIds.ts';
import {
  Merge,
  ImageUp,
  FileInput,
  Split,
  Shrink,
  FileLock2,
  FileEdit,
  ImageMinus,
  RotateCw,
  FileMinus,
  ListOrdered,
  FileOutput,
} from 'lucide-preact';

export const tools = [
  signEntry,

  highlightPdfEntry,

  redactEntry,

  {
    slug: 'merge',
    href: '/merge/',
    // MERGE-06: on a phone the empty-state hero (H1 + subhead + no-limit note)
    // pushed "Choose files" to ~700 CSS px on a 375-wide viewport, at the
    // bottom edge of the first screen for the most searched tool in the
    // suite. The existing condensable fold-away (data-hero-condensable, see
    // ToolHero.astro) only engages once a file is loaded; this flag renders
    // as `data-hero-phone-condensed` and folds the hero from first paint, on
    // phones only, regardless of whether a file is loaded yet.
    heroPhoneCondensed: true,
    icon: Merge,
    gridDescription:
      'Combine multiple PDFs into one document, in any order, with no page limit or watermark.',
    sitemapPriority: '0.9',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Merge PDF Online Free - No Subscription, No Signup | PDkef',
    seoDescription:
      'Merge PDF files online for free, with no file limit. Drag, reorder, and combine PDFs on your device. No upload, no signup, no watermark.',
    schemaName: 'PDkef - Merge PDF',
    toolName: 'Merge PDF',
    h1: 'Merge PDF Online Free: Combine Files in Your Browser',
    h1Name: 'Merge PDF',
    subhead:
      'Combine PDFs into one file and see every page before you download. Reorder, rotate or skip pages by drag-and-drop; page numbers are optional. Free, open source, and your files stay on your device.',
    ariaLabel: 'PDF merge tool',
    aboutHeading: 'How to merge PDF files online for free',
    aboutLead:
      'Combine multiple PDFs into one, right in your browser. No upload, no server. Your files never leave your device.',
    freeNoteLead:
      "Combine as many PDFs as you like, in any order, with no watermark and no page limits. Because merging runs on your device, there's nothing to upload and no usage to ration.",
    aboutSketch: 'waves',
    aboutIconPos: 'tr',
    steps: [
      { title: 'Add your PDFs and photos', text: 'Select or drag-and-drop the PDFs, or JPEG and PNG photos, you want to combine.' },
      { title: 'Arrange them', text: 'Sort by name or date, drag files into the order you want, or work on the pages themselves: every page of the result is shown below the list, and you can drag one anywhere, rotate it or skip it.' },
      { title: 'Download', text: 'Check Add page numbers if you want them, then tap Download. The merged file is built on your device as you go, so it is ready when you are.' },
    ],
    faq: [
      { question: 'Is PDkef really free?', answer: 'Yes. PDkef is completely free, with no limits, no signup, and no watermark on your merged PDF.' },
      { question: 'Are my files uploaded to a server?', answer: 'No. Nothing is uploaded. The tool runs on your device, in your browser, and your PDF files never leave it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'Does PDkef work on mobile?', answer: 'Yes. PDkef works in Chrome on Android and iOS, as well as desktop browsers on macOS and Windows.' },
      { question: 'Is there a file size or page limit?', answer: "No artificial limit is imposed by PDkef. The only constraint is your device's available memory, since merging happens locally." },
      { question: 'Can I combine scanned receipts or reports into one PDF?', answer: 'Yes - this is one of the most common uses. Add each scanned page or report PDF, reorder them, and merge into a single file for an expense report, portfolio, or ebook.' },
      { question: 'Can I add PDFs from Google Drive, Dropbox or iCloud?', answer: 'Yes. The simplest way is your device\'s own file picker, so PDkef never connects to those services. On Android, tap Choose files and pick Google Drive from the list next to Downloads. On iPhone or iPad, open Choose files, then Browse, and your Drive, Dropbox or iCloud Drive appears once its app is installed. On a Mac or Windows PC, the Drive, Dropbox or OneDrive desktop app\'s folder shows up in the file picker like any other folder. In Google Drive on a computer you can also right-click a PDF, choose Open with, then PDkef, which brings that one file to your device.' },
      { question: 'What happens to my files if I close the tab partway through?', answer: 'Nothing is lost. As you add files, reorder them, or rotate and skip pages, the tool auto-saves your file set, page order, rotations, and skips to local storage in your own browser, and restores it automatically the next time you open the tool on the same device. A very large set of files may not fit in your browser\'s local storage; if that happens the tool tells you the draft could not be saved rather than pretending it was, and merging itself keeps working either way. Saved drafts expire after 28 days without a change. On a shared device, clear site data when finished; that also removes saved drafts and preferences.' },
      { question: 'Can I merge photos with PDFs?', answer: 'Yes. Add JPEG or PNG photos beside your PDFs and each photo becomes one page, the size of the photo, in the order you set. It all happens on your device.' },
    ],
  },

  {
    slug: 'pdf-to-image',
    href: '/pdf-to-image/',
    icon: ImageUp,
    gridDescription:
      'Convert PDF pages into high-quality JPG or PNG images at the resolution you pick, with no watermark.',
    sitemapPriority: '0.9',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Convert PDF to Image Online Free - No Watermark | PDkef',
    seoDescription:
      'Convert PDF to image online for free: every page as a JPG or PNG, with no watermark. Nothing is uploaded: the conversion runs on your device.',
    schemaName: 'PDkef - PDF to Image',
    toolName: 'PDF to Image',
    h1: 'Convert PDF to Image Online Free',
    h1Name: 'Convert PDF to Image',
    subhead:
      'Turn each PDF page into a JPG or PNG at the resolution you pick, with no watermark. Free, open source, and your file stays on your device.',
    ariaLabel: 'PDF to Image tool',
    aboutHeading: 'How to convert PDF to JPG or PNG online for free',
    aboutLead:
      'Turn a PDF into images for a slideshow, a social post, or a page you need to paste into an email - right in your browser, with a resolution you pick yourself. A multi-page PDF downloads as one zip with an image for every page, and you can save any page on its own.',
    freeNoteLead:
      "Convert as many PDFs to JPG or PNG as you like, at the resolution you pick and with no watermark. Because conversion runs on your device, there's nothing to upload and no server cost to pass on to you.",
    aboutSketch: 'arcs',
    aboutIconPos: 'tr',
    steps: [
      { title: 'Add your PDF', text: 'Select or drag-and-drop the file you want to convert.' },
      { title: 'Choose format and quality', text: 'Pick PNG or JPG, and a quality level from Standard to Maximum.' },
      { title: 'Download', text: 'Download one zip with an image for every page, or one tall image. A short PDF is ready as soon as you stop adjusting; a long one is made when you tap Download.' },
    ],
    faq: [
      { question: 'Is PDkef really free?', answer: 'Yes. PDkef is completely free, with no limits, no signup, and no watermark on your converted images.' },
      { question: 'Does PDkef add a watermark to converted images?', answer: 'No. JPG and PNG exports here have no watermark, and every quality level is free to use. Because the conversion runs on your device, there is no server cost to recoup by limiting quality.' },
      { question: 'Are my files uploaded to a server?', answer: 'No. Nothing is uploaded. The tool runs on your device, in your browser, and your PDF never leaves it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'What is the difference between PNG and JPG?', answer: 'PNG keeps a transparent background and is lossless, which is best for text-heavy or graphic pages. JPG uses a white background and smaller file sizes, which works well for photos and scans.' },
      { question: 'What happens with a multi-page PDF?', answer: 'Each page becomes its own image file by default. Download saves them together in one zip file, and the save button on a page saves just that image. Choose "One tall image" to stack every page into a single image instead.' },
      { question: 'Can I turn a scanned worksheet or slide deck into images?', answer: 'Yes. Open the PDF, choose JPG or PNG, and each page - a scanned worksheet, presentation slide, or contract page - becomes its own image file ready to share or embed.' },
      { question: 'Can I convert just a few pages instead of the whole PDF?', answer: 'Yes. Skip the pages you do not want with the eye button on each page (or Include all, Skip all and Invert for the whole document), or type the pages you want in the Pages field, for example 1-3, 5, or 8- for page 8 to the end. Rotate turns a page the right way up before it is converted. Useful for pulling one diagram or photo out of a long scanned document without converting the rest.' },
      { question: 'What resolution do the images come out at?', answer: 'Pick Standard (about 72 DPI, the smallest files, fine for screens), High (about 144 DPI, sharp for most printing, and the default) or Maximum (about 216 DPI, best for zooming in or large prints). The setting controls how many pixels each page is rendered at, so a higher one gives you a sharper and larger image.' },
    ],
  },

  {
    slug: 'image-to-pdf',
    href: '/image-to-pdf/',
    icon: FileInput,
    gridDescription:
      'Combine JPG or PNG images into one PDF at their original quality, with no watermark.',
    sitemapPriority: '0.9',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Image to PDF Online Free - Combine JPG/PNG into One PDF | PDkef',
    seoDescription:
      'Image to PDF online for free: combine JPG or PNG images into one PDF, reorder the pages, then download. No upload, no signup, no watermark.',
    schemaName: 'PDkef - Image to PDF',
    toolName: 'Image to PDF',
    h1: 'Image to PDF Online Free: Combine JPG & PNG',
    h1Name: 'Image to PDF',
    subhead:
      'Combine JPG or PNG images into a single PDF in any order - scanned pages, photographed slides, or screenshots. Free, open source, and your images stay on your device.',
    ariaLabel: 'Image to PDF tool',
    aboutHeading: 'How to combine images into a PDF online for free',
    aboutLead:
      "Turn a stack of photographed pages, scanned receipts, or screenshots into one PDF you can actually send - reorder them first, then combine, right in your browser. Nothing is uploaded, which matters most for what people actually photograph this way: ID pages, medical forms, signed consent slips.",
    freeNoteLead:
      "Combine as many JPG or PNG images into a PDF as you like, at their original quality with no watermark. Because it runs on your device, there's nothing to upload and no limits to ration.",
    aboutSketch: 'arcs',
    aboutIconPos: 'tr',
    steps: [
      { title: 'Add your images', text: 'Select or drag-and-drop the JPG or PNG files you want to combine.' },
      { title: 'Reorder them', text: 'Drag the pages into the order you want, or sort them by name or date.' },
      { title: 'Download', text: 'Your PDF is ready as soon as you stop arranging, one image per page. Rename it if you like, then download.' },
    ],
    faq: [
      { question: 'Is the image to PDF tool really free?', answer: 'Yes. Like all tools on PDkef, this is completely free with no limits, no signup, and no watermark on the resulting PDF.' },
      { question: 'Are my images uploaded to a server?', answer: 'No. Nothing is uploaded. The tool runs on your device, in your browser, and your images never leave it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'What image formats are supported?', answer: 'JPG and PNG. Each image becomes its own page in the final PDF, in the order you arrange them. A file that is not a readable JPG or PNG is skipped, and the tool tells you.' },
      { question: 'Will my images be resized or compressed?', answer: 'No. Each image is embedded into its PDF page at full, original quality and at its native dimensions - no recompression or downscaling. A phone photo comes out upright, the way your phone shows it.' },
      { question: 'Can I combine scanned documents or school presentations into one PDF?', answer: 'Yes. This is exactly the use case it was built for - add as many image pages as you like (scanned pages, photographed slides, screenshots), reorder them, and download a single combined PDF.' },
      { question: 'Is there a limit on the number of images?', answer: "No artificial limit. The only constraint is your device's available memory, since everything runs locally." },
      { question: 'Can I mix JPG and PNG images in the same PDF?', answer: "Yes. Add any combination of JPG and PNG files and they combine into one PDF together, each embedded in its own format - there's no need to convert everything to one type first." },
      { question: 'Why does each page come out a different size?', answer: 'Every PDF page is sized to match its image exactly, one image pixel to one PDF point, so a portrait photo becomes a portrait page and a wide screenshot becomes a wide page. Nothing is cropped, stretched, or letterboxed to fit a standard paper size.' },
    ],
  },

  scanToPdfEntry,

  {
    slug: 'split',
    href: '/split/',
    icon: Split,
    gridDescription:
      'Extract specific pages or split a PDF into multiple files, with no page limit or watermark.',
    sitemapPriority: '0.9',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Split PDF Online Free - Extract Pages, No Upload | PDkef',
    seoDescription:
      'Split a PDF file online for free. Extract specific pages or separate into multiple documents in your browser. No upload, no signup, no watermark.',
    schemaName: 'PDkef - Split PDF',
    toolName: 'Split PDF',
    h1: 'Split PDF Online Free: Extract Pages',
    h1Name: 'Split PDF',
    subhead:
      'Extract a page range, pull out single pages, or break one PDF into several separate files. Free, open source, and your file stays on your device.',
    ariaLabel: 'PDF split tool',
    aboutHeading: 'How to split PDF files online for free',
    aboutLead:
      'Extract pages or split a PDF file into separate documents, right in your browser. No upload, no server. Your files never leave your device.',
    freeNoteLead:
      "Extract pages or split a PDF into separate files as often as you like, with no watermark or page caps. Because it runs on your device, there's nothing to upload and no usage to ration. Want to remove a few pages and keep the rest of the original document? Use <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/remove-pages/\">Remove PDF pages</a> instead: Split pulls the pages you pick out into a new file, Remove pages deletes them and keeps everything else.",
    aboutSketch: 'grid',
    aboutIconPos: 'tr',
    steps: [
      { title: 'Open your PDF', text: 'Select the PDF file you want to split or drag-and-drop it into the tool.' },
      { title: 'Choose one file or one per page', text: 'One PDF, already selected, puts the pages you keep into a single file. One PDF per page saves each page as its own PDF, together in one zip.' },
      { title: 'Select pages', text: 'Type page numbers and ranges (e.g., 1-3, 5, 8-), or skip the pages you do not want with the eye button on each page. Include all, Skip all and Invert work on the whole document, and Rotate turns any page the right way up.' },
      { title: 'Download', text: 'Tap Download 1 PDF, or Download N PDFs for one file per page, together in one zip. The files are prepared while you choose, so they are ready when you are.' },
    ],
    faq: [
      { question: 'Is the PDF split tool completely free to use?', answer: 'Yes. Like all tools on PDkef, the Split PDF tool is completely free with no limits, no signup required, and no watermarks added.' },
      { question: 'Are my PDF files uploaded to a server?', answer: 'No. Nothing is uploaded. The tool runs on your device, in your browser, and your files never leave it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'How do page ranges work?', answer: 'You can enter specific pages separated by commas (e.g., 1, 3, 5), closed ranges (e.g., 2-4), or open-ended ranges like "5-" (from page 5 to the end of the document).' },
      { question: 'What is the difference between "One PDF" and "One PDF per page"?', answer: 'One PDF keeps the pages you picked together, in order, as a single new file. One PDF per page saves each picked page as its own file, together in one zip. The preview shows which you have: one frame around the pages, or a frame around each page. Switch between them any time before you download.' },
      { question: 'Is there a limit on file size or number of pages?', answer: "There is no artificial limit. The tool can handle any file size and page count, constrained only by your device's system memory." },
      { question: 'Can I pull a single chapter or receipt out of a large PDF?', answer: 'Yes. Type the page range for just the chapter, invoice, or receipt you need, and Split extracts exactly those pages into their own file.' },
      { question: 'Can I compress the pages I extracted?', answer: 'Yes. With One PDF chosen, the Compress button opens the extracted pages in Compress PDF on your device, with nothing to open again.' },
      { question: 'Is this a PDF page extractor?', answer: 'Yes. Splitting and extracting are the same operation here: pick the pages you want and choose "One PDF per page" to pull each one out as its own file, or "One PDF" to extract a range into a single new PDF. If you want to remove a few pages and keep the rest of the document instead, use Remove PDF pages.' },
    ],
  },

  {
    slug: 'extract-pdf-pages',
    href: '/extract-pdf-pages/',
    variantOf: 'split',
    icon: FileOutput,
    gridDescription:
      'Pull the pages you need out of a PDF into a new file, and leave the original as it was.',
    sitemapPriority: '0.8',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Extract PDF Pages Online Free - No Upload or Signup | PDkef',
    seoDescription:
      'Extract pages from a PDF online for free. Pick the pages you need and save them as a new file in your browser. No upload, no signup, no watermark.',
    schemaName: 'PDkef - Extract PDF Pages',
    toolName: 'Extract PDF Pages',
    h1: 'Extract PDF Pages Online Free: Keep Just the Pages You Need',
    h1Name: 'Extract PDF Pages',
    subhead:
      'Pick the pages you want from a PDF and save them as a new file, or as one file per page. Your original stays as it was. Free, open source, and your file stays on your device.',
    ariaLabel: 'Extract PDF pages tool',
    aboutHeading: 'How to extract pages from a PDF online for free',
    aboutLead:
      'Pull a chapter, a receipt or a single signature page out of a longer PDF, right in your browser. You choose the pages, and they come out as a new PDF in their original order.',
    freeNoteLead:
      "Extract pages from as many PDFs as you like, with no watermark or page caps. Because it runs on your device, there's nothing to upload and no usage to ration. Want to break a whole document into many files instead? <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/split/\">Split PDF</a> is the same tool, set up for that. And if it is easier to name the pages you do not want, <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/remove-pages/\">Remove PDF Pages</a> drops them and keeps the rest of the document.",
    aboutSketch: 'grid',
    aboutIconPos: 'tr',
    steps: [
      { title: 'Open your PDF', text: 'Select the PDF you want pages from, or drag it into the tool. Every page appears in a grid, all of them included to begin with.' },
      { title: 'Pick the pages to keep', text: 'Type them in the Pages box, like 2-4, 9 or 8- for page 8 to the end, or tap Skip all and bring back just the ones you want with the eye button on each page. The preview shows what is in and what is left out.' },
      { title: 'Check them over', text: 'Open any page larger to be sure it is the right one, and rotate it if it came out sideways. The new file keeps the rotation.' },
      { title: 'Download your new PDF', text: 'Tap Download 1 PDF for all the pages together, or choose One PDF per page and tap Download N PDFs. The file is built while you choose, so it is ready when you are.' },
    ],
    faq: [
      { question: 'How do I extract pages from a PDF for free?', answer: 'Open the PDF, type the pages you want in the Pages box (or skip the others with the eye button on each page), and tap Download. The pages you picked arrive as a new PDF. It is free, with no signup and no watermark.' },
      { question: 'Are my PDF files uploaded to a server?', answer: 'No. Nothing is uploaded. The tool runs on your device, in your browser, and your file never leaves it, which is a comfort when the pages are a contract, a medical letter or an ID. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'How do I write which pages to extract?', answer: 'Separate pages with commas and use a dash for a range: 3 is one page, 2-4 is pages 2 to 4, and 1-3, 5, 8- is pages 1 to 3, page 5, and page 8 to the end. A range with nothing before the dash, like -4, means the first page to page 4. Pages always come out in their original order, and a page number past the end of the document shows a message under the box instead of guessing.' },
      { question: 'Does extracting change my original PDF?', answer: 'No. The tool reads your file and builds a new one from the pages you picked, so the original is untouched. The new file is named extracted_ followed by the original name, and you can click the name above the pages to change it before you download.' },
      { question: 'Can I save each extracted page as its own file?', answer: 'Yes. Choose One PDF per page instead of One PDF, and each page you picked becomes a separate file named after the original with the page number added, like report-page-3.pdf. They download together in one zip file.' },
      { question: 'Can I rotate or look at a page before I extract it?', answer: 'Yes. Every page can be opened larger, and each one has a Rotate button for pages that came out sideways. The rotation is saved into the extracted file. Undo and Redo are there if you change your mind about a pick.' },
      { question: 'Can I compress or sign the pages I extracted?', answer: 'Yes. With One PDF chosen, the Compress and Sign buttons open the extracted pages in those tools on your device, with nothing to open again. That is handy when a portal wants a smaller file or a form page needs your signature.' },
      { question: 'What if my PDF has a password?', answer: 'A protected PDF shows an Unlock button instead of its pages. Unlock takes the protection off on your device, and then you can pick your pages.' },
    ],
  },

  {
    slug: 'compress',
    href: '/compress/',
    // Was `false` while Compress was one short options card. Once a file is open, the file strip, the
    // level picker and the before/after result share the first screen, and on a laptop the whole
    // result page fits only with the hero folded to one line (src/tools/compress/e2e/compare-preview.spec.js;
    // the fold's history is in docs/view-density-control-spec.md 4.7).
    condenseOnLoad: true,
    icon: Shrink,
    gridDescription:
      'Shrink a PDF toward a size limit like 100KB, with quality controls and no daily cap.',
    sitemapPriority: '0.9',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Compress PDF to 100KB Free - No Upload, No Login, No Ads | PDkef',
    seoDescription:
      "Compress PDF to 100KB free, right in your browser. If it can't hit the target, we say so instead of guessing. No upload, signup, or watermark.",
    schemaName: 'PDkef - Compress PDF',
    toolName: 'Compress PDF',
    h1: 'Compress PDF to 100KB Free: Reduce File Size',
    h1Name: 'Compress PDF to 100KB',
    subhead:
      'Shrink or resize a PDF to a size limit like 100KB, for application portals and upload forms that cap the file. The images inside get smaller, while text and links stay exactly as they are. Free, open source, and your file stays on your device.',
    ariaLabel: 'PDF compress tool',
    aboutHeading: 'How to compress a PDF online for free',
    aboutLead:
      "Reduce the file size of your PDFs, right in your browser. No upload, no server. Most of a PDF's weight is usually its images, so that is what gets smaller: photos and scans are recompressed in place, and text, drawings and links stay sharp and selectable. A PDF made only of text and drawings has nothing to shrink this way, and the tool says so before you start. If a file can't get any smaller, you keep your original and the tool tells you. For a scan that has to go smaller still, you can turn the pages into pictures, which makes the text unselectable and the links stop working.",
    freeNoteLead:
      "Shrink PDFs to a target like 100KB for strict portal limits as many times as you need, with no watermark or daily cap. Because compression runs on your device, there's nothing to upload and no server cost to pass on to you.",
    aboutSketch: 'waves',
    aboutIconPos: 'br',
    steps: [
      { title: 'Open your PDF', text: 'Select or drag in the file you want to compress. It stays on your device.' },
      { title: 'Pick how small', text: 'Your PDF shrinks right away at Balanced. Pick Smallest or Sharpest instead, or Exact size and enter a limit like 100 KB, 200 KB, or 1 MB.' },
      { title: 'Compress and download', text: 'Compare page 1 before and after with the sizes shown, and download your compressed file.' },
    ],
    faq: [
      { question: 'Can I compress a PDF to 100KB for free?', answer: 'Yes, you can set 100KB as the target for free. Choose Exact size and select the 100 KB shortcut. The tool tries to get at or below the limit, not exactly 100KB. A long or detailed PDF may not fit; check the actual output size and readability before uploading it elsewhere.' },
      { question: 'How does the target size compression work?', answer: 'If the file is already under the target, it is kept unchanged. Otherwise the tool recompresses the images inside it, stepping down from the best quality until a step fits, then fine-tuning between that step and the one above it to keep the sharpest result that still fits. Text and links are not touched. If no step fits, you get the smallest result and a note saying the target was missed; turning the pages into pictures can go smaller still, at the cost of selectable text. Everything happens in your browser.' },
      { question: 'Is my PDF uploaded anywhere?', answer: 'No. Nothing is uploaded. Compression runs on your device, in your browser, and your file, whether it is a tax record, a scanned ID, or a contract, never leaves it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'What is the difference between the compression levels?', answer: 'Smallest, Balanced and Sharpest recompress only the images. Smallest scales each image to at most 1000 pixels on its long side at JPEG quality 40, Balanced to 1600 pixels at quality 60, and Sharpest to 2400 pixels at quality 80. Text and drawings are the same at every level. The saving depends on how much of the file is images, so a PDF that is mostly text may not get smaller. Exact size steps down through these, and further when it needs to, until the file fits.' },
      { question: 'Does compressing a PDF affect text search or copying?', answer: 'No. Compressing recompresses only the images, so text stays selectable and searchable, and links keep working. The one exception is the Turn pages into pictures switch, which you turn on yourself: it makes each page an image, so the result loses selectable text and links. Keep the original if you need them.' },
      { question: 'Is there a limit on the file size I can compress?', answer: "No artificial limit - no daily task cap, no watermark, no paywall. Most online compressors impose limits because server processing costs them money. This tool runs entirely on your device, so the only constraint is your device's available memory." },
      { question: 'Can I target a custom size, like 110KB or 250KB, not just the presets?', answer: 'Yes. The 100 KB, 200 KB, 500 KB, and 1 MB quick-picks are shortcuts. Enter your own limit in the KB field, then check whether the downloaded result met it. A target is not a guarantee that every PDF can fit while remaining readable.' },
      { question: 'Does this tool resize a PDF?', answer: 'This tool changes file size, not page dimensions. Exact size shrinks how many bytes the file takes up on disk. It does not change the paper size or page dimensions, and every page keeps its original width and height. If you need to change the page size itself, this is not that tool.' },
      { question: 'Is this a PDF size reducer?', answer: "Yes. Choose Exact size, pick or enter a limit like 100KB, and the tool shrinks the images inside the PDF to get at or below it, keeping text and links as they are. If the images alone can't get the file under the limit, it says so and shows the smallest size it reached." }, { question: 'Can I compress a PDF that is in Google Drive?', answer: 'Yes. Tap Choose file and pick Google Drive in your device\'s file picker (on iPhone or iPad, tap Browse), or, on a computer, right-click the PDF in Drive, choose Open with, then PDkef. Either way the PDF goes from Drive to your device and nowhere else.' },
    ],
  },

  {
    slug: 'compress-image',
    href: '/compress-image/',
    // Same island and loaded layout as compress, so the same fold.
    condenseOnLoad: true,
    icon: ImageMinus,
    gridDescription: 'Shrink a JPG or PNG toward a size limit like 100KB, for portals that cap a photo separately, with no daily cap.',
    sitemapPriority: '0.8',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Compress Image to 100KB Free - JPG Photo, 50KB or 20KB | PDkef',
    seoDescription:
      'Compress a JPG or PNG photo to 100KB, 50KB or 20KB for exam forms and job portals. Free, no signup, no watermark, several photos at once. Nothing is uploaded.',
    schemaName: 'PDkef - Compress Image',
    toolName: 'Compress Image',
    h1: 'Compress Image to 100KB Free: Reduce Photo Size',
    h1Name: 'Compress Image to 100KB',
    subhead:
      'Shrink a JPG or PNG photo to a size limit like 100KB, or 20KB for portals that cap the photo separately. The smaller photo and its size show as soon as you pick it, and you can set any other limit. Free, open source, and your photo stays on your device.',
    ariaLabel: 'Compress image tool',
    aboutHeading: 'How to compress an image online for free',
    aboutLead:
      "Reduce the file size of a JPG or PNG, right in your browser. No upload, no server. If your photo is already under the target, it comes back unchanged. Otherwise the output is a JPEG: a transparent PNG background is filled in white, and re-encoding drops EXIF metadata, including location. If a tiny target can't be hit without making a large photo unreadable, the tool says so and hands you the smallest result it found instead of quietly returning something too big.",
    freeNoteLead:
      "Shrink a photo to a target like 100KB, or 20KB for a strict portal photo cap, as many times as you need, with no watermark or daily limit. Because compression runs on your device, there's nothing to upload and no server cost to pass on to you. Need to shrink a PDF document instead? Use <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/compress/\">Compress PDF</a>.",
    aboutSketch: 'arcs',
    aboutIconPos: 'br',
    steps: [
      { title: 'Add your photo', text: 'Select or drag in the JPG or PNG you want to shrink, or several at once. It stays on your device.' },
      { title: 'Set a target size', text: 'Enter a limit in KB, or pick a shortcut like 50 KB, 100 KB, or 500 KB for a portal\'s cap. The photo is compressed as soon as you pick it, and again whenever you change the target.' },
      { title: 'Compress and download', text: 'Check the actual output size and dimensions, and download your file.' },
    ],
    faq: [
      { question: 'Can I compress an image to 100KB for free?', answer: 'Yes. Enter 100 KB as the target, or use the shortcut. The tool tries to get at or below the limit, not exactly 100KB. A large, detailed photo may not fit that small; check the actual output size before uploading it to a portal.' },
      { question: 'How does target size compression work for a photo?', answer: 'If the image is already under the target, it is kept unchanged. Otherwise, the tool searches image scale and JPEG quality settings until it gets at or below your target, within a time limit. If it cannot reach the target, it returns the smallest result found and tells you the target was missed. Everything happens in your browser.' },
      { question: 'What file type does the compressed image come out as?', answer: 'A JPEG, whatever format you started with, whenever the tool had to compress it. If your original was a PNG with a transparent background, that transparency is filled in white first, since a JPEG has no transparency of its own. A file that is already under the target comes back exactly as it was, PNG included.' },
      { question: 'Will compressing a screenshot or scan of text look blurry?', answer: 'It can. JPEG compression is built for photos, and a small target size can leave visible artefacts around sharp edges like text or fine lines, more so on a screenshot or scanned document than on an ordinary photo. If the result looks too rough to read, try a larger target.' },
      { question: 'Does compressing remove information from my photo?', answer: 'Yes. Re-encoding to JPEG drops EXIF metadata, including the location a phone camera often records, along with the camera model and timestamp. That is a side effect of redrawing the pixels rather than a deliberate scrub, so do not rely on it as one, but the compressed copy carries none of it. If you need to keep that metadata, do not run the photo through this tool.' },
      { question: 'Can I compress several photos at once?', answer: 'Yes. Pick or drop several JPG or PNG files, or drop a whole folder, and set one target. Each photo is compressed on its own to that size or less, and a list shows each one\'s new size and whether it fit. Download saves them together in one zip file, and each photo also has its own Save.' },
      { question: 'Is this built for job applications and portals that cap photo size?', answer: "Yes, exactly that. Many application portals cap a photo at 20 to 50KB and a document at 100 to 200KB, checked separately, so one \"under 100KB\" result does not necessarily clear the photo limit. Set your own target here, including one below 100KB, to match whatever the portal actually asks for." },
      { question: 'Is my photo uploaded anywhere?', answer: 'No. Nothing is uploaded. Compression runs on your device, in your browser, and your photo, including a scanned ID, passport photo, or signature image, never leaves it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: "What's the difference between this and Compress PDF?", answer: 'This tool takes a JPG or PNG image and shrinks it to a target size. Compress PDF does the same for the images inside a PDF, and leaves its text as it is. Use whichever matches what you actually have; if a form needs both a smaller document and a smaller photo, use both tools.' },
    ],
  },

  {
    slug: 'unlock',
    href: '/unlock/',
    // Condenses on load like every page-grid tool (the default); nothing special here.
    icon: FileLock2,
    gridDescription: 'Add a password to secure your PDF or remove a known password.',
    sitemapPriority: '0.8',
    sitemapChangefreq: 'weekly',
    seoTitle: 'Unlock or Protect a PDF Free - Add or Remove Password | PDkef',
    seoDescription:
      'Unlock a PDF free: print and copy restrictions come off with no password, and an open password comes off if you know it. Or add one. Nothing is uploaded.',
    schemaName: 'PDkef - Protect & Unlock PDF',
    toolName: 'Protect & Unlock PDF',
    h1: 'Unlock or Protect a PDF Free',
    h1Name: 'Unlock or Protect a PDF',
    subhead:
      'Remove a PDF password you know, or add one of your own. Print and copy restrictions come off with no password at all. Free, open source, and your file stays on your device.',
    ariaLabel: 'PDF unlock tool',
    aboutHeading: 'How to unlock or password-protect a PDF online for free',
    aboutLead:
      'Add or remove a PDF password, right in your browser. No upload, no server. Your file and its password never leave your device.',
    freeNoteLead:
      'Protect or unlock as many PDFs as you like, with no watermark or usage caps. Because the file and its password are processed on your device, nothing is ever uploaded.',
    aboutSketch: 'rings',
    aboutIconPos: 'tl',
    steps: [
      { title: 'Open your PDF', text: 'Select or drag-and-drop the file you want to protect or unlock.' },
      { title: 'Enter a password', text: 'If the PDF asks for a password to open, type it to remove it. If it only blocks printing or copying, there is nothing to type. To protect a file, set a new password.' },
      { title: 'Unlock or protect, then download', text: 'Click Unlock PDF or Protect PDF. When the copy is ready, download it with the password removed or added.' },
    ],
    faq: [
      { question: 'Is my PDF or its password uploaded anywhere?', answer: 'No. Nothing is uploaded. The password and the file are processed on your device, in your browser, whether you are adding or removing protection, and neither leaves it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'Do I need to know the PDF password to unlock it?', answer: 'Only if the PDF asks for a password before it opens. A PDF that opens fine but will not let you print, copy or edit unlocks with no password at all: open it here and the tool takes the restrictions off on its own. A PDF that asks for a password to open needs that password. A wrong one just shows an error and you can try again, with nothing sent anywhere. This tool does not crack, guess, or recover unknown passwords.' },
      { question: 'Why does my PDF open but not let me print or copy?', answer: 'It has a permissions password (the PDF standard calls it the owner password) and no open password. The file is still encrypted, but with a key any PDF reader can work out, and the restrictions are flags that ask the reader app to respect them. That is why they can come off here without a password: the tool saves a plain copy with no encryption, and that copy prints, copies and edits like any other PDF.' },
      { question: 'How do I add a password to a PDF?', answer: 'Open a PDF that is not already encrypted and the tool switches to protect mode automatically. Set the password you want, click Protect PDF, and download a copy that requires that password to open. The copy is encrypted with AES-256, the strongest encryption the PDF format defines, so the password is the part that matters: a long one you do not use anywhere else is worth it.' },
      { question: 'Is there a limit on file size?', answer: "No artificial limit. Both protecting and unlocking run entirely on your device, so the only constraint is your device's available memory." },
    ],
  },

  {
    slug: 'organize-pdf',
    href: '/organize-pdf/',
    toolId: 'edit-pdf',
    icon: FileEdit,
    gridDescription:
      'Put pages in order, remove the ones you do not need, turn them upright, and add page numbers, all in a single pass.',
    sitemapPriority: '0.9',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Organize PDF Online Free - Reorder, Remove, Rotate | PDkef',
    seoDescription:
      'Organize PDF pages online for free: drag to reorder, remove pages you do not need, rotate sideways scans and add page numbers. Nothing is uploaded.',
    schemaName: 'PDkef - Organize PDF',
    toolName: 'Organize PDF',
    h1: 'Organize PDF Online Free: Reorder, Remove, Rotate Pages',
    h1Name: 'Organize PDF',
    subhead:
      'Drag pages into the order you want, skip the ones you do not need, turn sideways pages upright, and number them. Free, open source, and your file stays on your device.',
    ariaLabel: 'Organize PDF pages tool',
    aboutHeading: 'How to organize PDF pages online for free',
    aboutLead:
      'Put the pages of a PDF in the order you want, right in your browser. You see every page as a thumbnail, so you can sort, drop and turn them by eye. Your file stays on your device.',
    freeNoteLead:
      "Organize as many PDFs as you like, with no watermark or daily cap. Because everything happens on your device, there's nothing to upload and no usage to ration. If you only need one job done, there are pages for each: <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/rotate-pdf/\">Rotate PDF</a>, <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/remove-pages/\">Remove PDF pages</a> and <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/add-page-numbers-to-pdf/\">Add page numbers</a>. They open the same page grid. And to pull a few pages out into their own file, leaving the original untouched, use <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/extract-pdf-pages/\">Extract PDF pages</a>.",
    aboutSketch: 'arcs',
    aboutIconPos: 'br',
    steps: [
      { title: 'Open your PDF', text: 'Click Choose file or drag and drop a PDF into the tool. Every page appears as a thumbnail, in its current order. Nothing is uploaded.' },
      { title: 'Sort the pages', text: 'Drag a page to where it belongs, or focus it and press the left or right arrow key to move it one place. Click a page to see its buttons: the eye skips a page you do not want, Rotate turns it 90 degrees at a time, and Open shows it larger. Tick "Add page numbers" if you want them, and use Undo and Redo if you change your mind.' },
      { title: 'Download the new order', text: 'Download the organized PDF. The pages come out in exactly the order you see, without the skipped ones. It is built on your device while you work, so it is ready when you are.' },
    ],
    faq: [
      { question: 'How do I organize the pages of a PDF?', answer: 'Open the PDF and every page shows as a thumbnail. Drag pages into the order you want, skip the ones you do not need, and turn any that are sideways. When the grid looks right, download. The pages in the new file follow the grid exactly, and all of your changes are applied together in one pass.' },
      { question: 'How do I put the pages of a PDF in a different order?', answer: 'Drag a page to a new position, or focus a page and press the left or right arrow keys to move it one place. On a phone or tablet, touch and hold a page, then drag. The grid updates as you go, and the final order you see is the order of the downloaded PDF.' },
      { question: 'How do I delete pages while I organize?', answer: 'Click a page and press its eye button, or select it and press Delete, to skip it. A skipped page stays in place, dimmed, so you can still see it and change your mind, and it is left out of the download. Include all, Skip all and Invert work on the whole document. Your original file is never changed.' },
      { question: 'How do I turn sideways or upside-down pages upright?', answer: 'Click the page and press Rotate, or select it and press R. Each press turns that page 90 degrees, and the thumbnail updates straight away so you can check it before you download. Only the pages you rotate change, the rest stay as they were.' },
      { question: 'Can I add page numbers once the order is right?', answer: 'Yes. Tick "Add page numbers" before you download. The numbers are printed at the bottom centre of each page and count from 1 in the new order, so skipped pages are not counted.' },
      { question: 'Are my PDF files uploaded to a server?', answer: 'No. Nothing is uploaded. The tool runs on your device, in your browser, and your file never leaves it. Every step, reordering, skipping, rotating and numbering, happens there. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'Can I organize a password-protected PDF?', answer: 'A protected PDF shows an Unlock it button instead of the page grid. Unlock removes the protection on your device, and then you can organize the file. A PDF that only blocks editing or printing unlocks with no password at all; one that asks for a password to open needs that password, and nothing is guessed or recovered for you.' },
      { question: 'Can I remove every page, or is there a file size limit?', answer: "There is no artificial size limit. The only constraint is your device's available memory, since everything runs in the browser. A PDF needs at least one page, so if every page is skipped there is nothing to download until you include one again." },
    ],
  },

  {
    slug: 'rotate-pdf',
    href: '/rotate-pdf/',
    variantOf: 'organize-pdf',
    icon: RotateCw,
    gridDescription: 'Turn a sideways or upside-down page upright, one page or several, and save the result.',
    sitemapPriority: '0.8',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Rotate PDF Online Free - Turn Pages Upright | PDkef',
    seoDescription:
      'Rotate a PDF online for free: turn a sideways or upside-down page upright, one page or several, then save it. Nothing is uploaded, it stays on your device.',
    schemaName: 'PDkef - Rotate PDF',
    toolName: 'Rotate PDF',
    h1: 'Rotate PDF Online Free: Turn Pages Upright',
    h1Name: 'Rotate PDF',
    subhead:
      'Fix a sideways or upside-down scan by turning the page a quarter turn at a time. You see each page change as you go. Free, open source, and your file stays on your device.',
    ariaLabel: 'Rotate PDF pages tool',
    aboutHeading: 'How to rotate a PDF online for free',
    aboutLead:
      'Open your PDF, turn the pages that are the wrong way round, and save a corrected copy. It all happens in your browser, so the file stays with you.',
    freeNoteLead:
      "Rotate as many pages in as many PDFs as you like, with no watermark or daily cap. Because the turning happens on your device, there's nothing to upload and no usage to ration. The same tool can also remove, reorder and number pages in the same pass, if the document needs more than a quarter turn: see <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/organize-pdf/\">Organize PDF</a>.",
    aboutSketch: 'arcs',
    aboutIconPos: 'br',
    steps: [
      { title: 'Open your PDF', text: 'Click Choose file or drag and drop the PDF into the tool. Every page appears as a thumbnail, so you can spot the ones lying on their side.' },
      { title: 'Turn the pages that need it', text: 'Click a page (on a phone, tap it) and press its Rotate button, or select it and press R. Each press turns that page a quarter turn clockwise, and its thumbnail turns with it, so you can see it upright before you save. Pages you leave alone stay exactly as they were.' },
      { title: 'Download the corrected PDF', text: 'Download the new file. It is built on your device while you work, so it is ready when you are, and the original on your device is not touched.' },
    ],
    faq: [
      { question: 'How do I rotate a page in a PDF?', answer: 'Open the PDF, click the page and press its Rotate button (or select it and press R). The page turns a quarter turn and the thumbnail shows it straight away. When every page looks right, download the corrected PDF.' },
      { question: 'Can I rotate just one page, or only some pages?', answer: 'Yes. Rotation is per page: turn the ones that are the wrong way round and leave the rest. Only the pages you turned change in the saved file.' },
      { question: 'Which way does a page turn, and how do I go back?', answer: 'Each press turns the page 90 degrees clockwise. For a counterclockwise turn, press three times. Four presses bring the page back to where it started, and Undo and Redo step back and forward through everything you have done.' },
      { question: 'Does rotating a PDF lower its quality?', answer: "No. Rotating changes the page's rotation setting in the new file. The text, images and drawings on the page are copied as they are, not re-drawn or recompressed, so nothing gets blurrier or bigger." },
      { question: 'Will the pages stay rotated when I open the PDF elsewhere?', answer: "Yes. The turn is saved inside the PDF as the page's own rotation, the setting PDF viewers and printers read, so the page opens the way you left it. If a page already had a rotation, your turn is added to it." },
      { question: 'My scan came out sideways. Can I fix it?', answer: 'Yes, that is the most common reason to rotate. Open the scanned PDF, turn the sideways pages until they stand upright in the thumbnails, and download the new file. The pages are turned, not retyped or re-scanned, so the scan looks just as it did, only the right way up.' },
      { question: 'Are my PDF files uploaded to a server?', answer: 'No. Nothing is uploaded. The tool runs on your device, in your browser, and your file never leaves it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
    ],
  },

  {
    slug: 'remove-pages',
    href: '/remove-pages/',
    variantOf: 'organize-pdf',
    icon: FileMinus,
    gridDescription:
      'Delete the pages you do not need and keep the rest of your PDF, with no page limit or watermark.',
    sitemapPriority: '0.8',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Remove Pages from PDF - Delete Pages Online Free | PDkef',
    seoDescription:
      "Remove pages from a PDF online for free. Click the pages you don't need, delete them and download the rest. Nothing is uploaded, it stays on your device.",
    schemaName: 'PDkef - Remove PDF Pages',
    toolName: 'Remove PDF Pages',
    h1: "Remove PDF Pages Online Free: Delete the Ones You Don't Need",
    h1Name: 'Remove PDF Pages',
    subhead:
      'Click the pages you want gone, check the thumbnails, and download everything else as a new PDF. Free, open source, and your file stays on your device.',
    ariaLabel: 'Remove PDF pages tool',
    aboutHeading: 'How to remove pages from a PDF online for free',
    aboutLead:
      'Delete one page, a handful, or most of a document, right in your browser. You see every page as a thumbnail before you decide, and the file never leaves your device.',
    freeNoteLead:
      "Remove pages from as many PDFs as you like, with no watermark or daily cap. Because it all happens on your device, there's nothing to upload and no usage to ration. This is the same page tool as <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/organize-pdf/\">Organize PDF</a>, which also reorders, rotates and numbers pages. Want the opposite, pulling the pages you want into a new file? Use <a class=\"font-medium text-[var(--color-primary-text)]\" href=\"/extract-pdf-pages/\">Extract PDF pages</a>: extract takes the pages you pick into a new file, while remove drops the ones you don't and keeps the rest.",
    aboutSketch: 'arcs',
    aboutIconPos: 'br',
    steps: [
      { title: 'Open your PDF', text: 'Click Choose file or drag and drop a PDF into the tool. Every page appears as a thumbnail, so you can spot the ones to remove by eye.' },
      { title: 'Skip the pages you want removed', text: 'Click a page and press its eye button, or select it and press Delete. A skipped page stays in place, dimmed and marked "Skipped", and is left out of the download. The heading keeps count, for example "3 pages skipped". Changed your mind? Press the eye again, or use Undo.' },
      { title: 'Download what is left', text: 'Tap Download edited PDF. The new file keeps every page you did not skip, in their original order, and is built on your device while you work, so it is ready when you are.' },
    ],
    faq: [
      { question: 'Are my PDF files uploaded to a server?', answer: 'No. Nothing is uploaded. The tool runs on your device, in your browser, and your file never leaves it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'How do I remove a single page from a PDF?', answer: 'Open the PDF, click the page and press its eye button (or select it and press Delete). The page is dimmed and marked "Skipped", and the heading says "1 page skipped". Download edited PDF gives you a copy without it.' },
      { question: 'How do I delete several pages at once?', answer: 'Skip them one after another with the eye button or the Delete key. For a long run, Skip all puts every page out of the file, and you then press the eye on the few you want to keep. Invert swaps what is kept and what is skipped, and Include all brings everything back.' },
      { question: 'Can I find and remove blank pages?', answer: "Yes, by eye. Every page is shown as a thumbnail, so a blank page is easy to spot. Click it and skip it. Open shows any page larger if you want a closer look before deciding. The tool doesn't detect blank pages on its own." },
      { question: 'I skipped the wrong page. Can I undo it?', answer: 'Yes. Press the eye on that page again to include it, or use Undo to step back through your changes, and Redo to step forward. Nothing is removed until you download, so you can change your mind as often as you like.' },
      { question: 'Does it change my original PDF?', answer: 'No. The tool builds a new file from the pages you kept and offers it as a download, named with "_modified" after your original file name, which you can rename before downloading. The PDF you opened is left exactly as it was.' },
      { question: 'Can I remove every page?', answer: 'No. A PDF needs at least one page. If every page is skipped, the download shows "Every page is skipped" and stays unavailable until you include a page again.' },
      { question: 'What is the difference between removing pages and extracting them?', answer: 'They are two sides of the same job. Removing drops the pages you do not want and keeps the rest of the document. Extracting pulls the pages you do want into a new file. Use Extract PDF pages for that; this page is for taking pages out.' },
    ],
  },

  {
    slug: 'add-page-numbers-to-pdf',
    href: '/add-page-numbers-to-pdf/',
    variantOf: 'organize-pdf',
    icon: ListOrdered,
    gridDescription: 'Number every page of a PDF at the bottom centre, in the order the pages end up.',
    sitemapPriority: '0.8',
    sitemapChangefreq: 'monthly',
    seoTitle: 'Add Page Numbers to PDF Online Free - No Upload | PDkef',
    seoDescription:
      'Add page numbers to a PDF online for free. Tick one box and every page is numbered at the bottom centre, in its final order. Nothing is uploaded.',
    schemaName: 'PDkef - Add Page Numbers to PDF',
    toolName: 'Add Page Numbers to PDF',
    h1: 'Add Page Numbers to PDF Online Free: Number Every Page in One Tick',
    h1Name: 'Add Page Numbers to PDF',
    subhead:
      'Tick one box and every page gets its number at the bottom centre. Free, open source, and your file stays on your device.',
    ariaLabel: 'Add page numbers to PDF tool',
    aboutHeading: 'How to add page numbers to a PDF online for free',
    aboutLead:
      'A report, a scanned stack or a set of slides is easier to refer to once every page has a number. Open the PDF, tick "Add page numbers", and download. Each page gets a plain 1, 2, 3 at the bottom centre, counted in the order the pages appear in the file you download.',
    freeNoteLead:
      'Number as many PDFs as you like, with no watermark and no daily cap. The same tool also removes, reorders and rotates pages, and the numbers are added after those changes, so they always follow the final order. That side of it is covered on the <a class="font-medium text-[var(--color-primary-text)]" href="/organize-pdf/">Organize PDF</a> page.',
    aboutSketch: 'arcs',
    aboutIconPos: 'br',
    steps: [
      { title: 'Open your PDF', text: 'Click Choose file or drag and drop a PDF into the tool. You will see all of its pages as thumbnails.' },
      { title: 'Tick "Add page numbers"', text: 'The checkbox sits at the top of the side panel, above the page actions. It starts unticked, so nothing is stamped until you choose it.' },
      { title: 'Download', text: 'Download the numbered PDF. It is built on your device while you work, so it is ready as soon as you are. The file is named after yours with _modified added (you can rename it), and your original is untouched.' },
    ],
    faq: [
      { question: 'How do I add page numbers to a PDF?', answer: 'Open the PDF, tick "Add page numbers" in the side panel, and download. Every page is stamped with its number, starting at 1 on the first page, and the result is a new file.' },
      { question: 'Where do the page numbers appear, and what do they look like?', answer: 'Each number is printed at the bottom centre of its page, about 22 points (roughly a third of an inch) up from the bottom edge. It is a plain number in 12 point Helvetica, in dark grey.' },
      { question: 'What happens if I skip, remove or move pages as well?', answer: 'The numbers are added last. A skipped page is left out of the download and is not counted, and a page you drag to a new place is numbered by where it lands, so the numbers always run 1, 2, 3 through the final file.' },
      { question: 'Does it change my original PDF?', answer: 'No. You download a separate copy, named like yourfile_modified.pdf, and the file you opened stays as it was.' },
      { question: 'Are my PDF files uploaded to a server?', answer: 'No. Nothing is uploaded. The numbering runs in your browser, on your device, and your file never leaves it. There is no processing server. For offline use, install PDkef and let its required assets load while connected.' },
      { question: 'Is there a file size limit?', answer: "There are no artificial file size limits. The only constraint is your device's available memory, since all processing runs locally in the browser." },
    ],
  },
// Every grid title is the tool's TOOL_PAGES label (ARCH-63), so it is added once here, not per entry.
].map((tool) => ({ ...tool, gridTitle: labelOf(tool.slug) }));

export const toolsBySlug = Object.fromEntries(tools.map((tool) => [tool.slug, tool]));

// A page's URL is always /<slug>/, but the island behind it keeps the id it
// stores drafts, recents, ratings and hand-offs under. `toolId` names that id
// when it differs from the slug (organize-pdf stores as 'edit-pdf'); a
// `variantOf` landing page shares its parent's island, so it shares the id.
/** @testSeam */ export const toolIdOf = (entry) =>
  entry.toolId ?? (entry.variantOf ? toolIdOf(toolsBySlug[entry.variantOf]) : entry.slug);

// Lists a person picks from show each tool once; variants are extra doors in.
export const listedTools = tools.filter((tool) => !tool.variantOf);
