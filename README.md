# PDkef - Free Online PDF Tools Suite

**Use it at [pdkef.com](https://pdkef.com/).** There's nothing to install and no account to make: open a tool in your browser, and your files stay on your device.

PDkef began with a real errand. My partner needed to download all her course slides into a single PDF before an exam, and separately to sign a summer-camp consent form that had arrived over WhatsApp. We went looking for tools. One capped the number of pages. One wanted a paid subscription plus a Windows install. One just felt like a place you would not want to send personal documents. So I built the tool I wanted for myself, and named it PDF + *kef* ("fun" in Hebrew) = PDkef.

Then I wanted to share it. I believe simple tools like these should be free and accessible to everyone, so nobody has to hunt for a decent one or hand personal documents to a sketchy site. That's the whole premise. No server, no uploads, no accounts, no limits, no watermark, no catch. Your files never leave your device. It's free and open source, and stays that way because a tool like this is cheap to build and nearly free to run. It started as a merger and is now a full suite of PDF tools that run in your browser.

## The tools

Each one opens straight in your browser at pdkef.com, on a phone or a computer.

- **[Sign PDF](https://pdkef.com/sign/)** - fill and sign a form on iPhone, Android or your computer: add text, check marks and a signature, including to PDFs that arrived on WhatsApp.
- **[Highlight PDF](https://pdkef.com/highlight-pdf/)** - highlight text the way you would with a marker, on scanned pages too, and add a comment to any highlight.
- **[Blur or redact a PDF](https://pdkef.com/redact/)** - blur, black out, or permanently delete text.
- **[Merge PDF](https://pdkef.com/merge/)** - combine PDF files in the order you choose, with no file limit.
- **[Split PDF](https://pdkef.com/split/)** - split a PDF into separate files, or [extract just the pages you need](https://pdkef.com/extract-pdf-pages/).
- **[Compress PDF](https://pdkef.com/compress/)** - shrink a PDF to a size like 100KB. If it can't reach the target, it says so.
- **[Organize PDF](https://pdkef.com/organize-pdf/)** - drag pages into order, [remove pages](https://pdkef.com/remove-pages/), [rotate sideways pages](https://pdkef.com/rotate-pdf/) and [add page numbers](https://pdkef.com/add-page-numbers-to-pdf/).
- **[Unlock or protect a PDF](https://pdkef.com/unlock/)** - remove a PDF password, or add one. The file and its password stay on your device.
- **[PDF to Image](https://pdkef.com/pdf-to-image/)** - turn PDF pages into JPG or PNG images.
- **[Image to PDF](https://pdkef.com/image-to-pdf/)** - combine JPG or PNG images into one PDF.
- **[Scan to PDF](https://pdkef.com/scan-to-pdf/)** - scan documents with your phone camera or photos you already have, then straighten and clean up the pages.
- **[Compress Image](https://pdkef.com/compress-image/)** - shrink a photo to 100KB or less.

## Why it's built this way

**No server, by design - not by accident.** This isn't a backend that happens to be fast; there is no backend at all. The app is a static site. When you drop your PDFs in, the work runs in your browser tab using WebAssembly-backed PDF libraries, and the result never leaves your machine. I treat this as the central constraint of the project - if a future version of me is ever tempted to add a "quick" API call, that's a bug, not a feature.

**Private enough to work offline.** Because there's no server in the loop, the app works fully offline once it's loaded, and it's installable as a PWA. Your PDFs are yours; the tool just happens to live in a browser tab.

**Your work survives a crash, without a server.** PDkef remembers the PDFs you open in your browser's own storage on this device. Sign, Redact, Highlight, Merge and Scan also save your work on the file as you go, and restore it when you come back. Most online PDF editors can't offer crash recovery without keeping a copy of your file on their servers; because PDkef keeps it on your own device, you get "pick up where you left off" without a single byte leaving your machine. It's a convenience cache, not permanent storage: PDkef keeps your six most recently opened files and clears each one automatically after 28 days of inactivity, whether or not it still has unsaved work in it. You can also remove any of them yourself from the recent files on the home page.

**Type in your own alphabet, right-to-left included.** The Sign tool's text boxes and typed signatures work in 20 languages and scripts: every Latin-script language, Chinese (Simplified and Traditional), Hindi, Marathi and other Devanagari languages, Arabic, Bengali, Telugu, Tamil, Punjabi (Gurmukhi), Russian, Ukrainian and other Cyrillic languages, Urdu, Japanese, Dari and Farsi, Vietnamese, Korean, Thai, Pashto, Greek, Hebrew, Malayalam, and Turkish. Hebrew and Arabic text boxes grow leftward from a fixed right edge, the way right-to-left writing actually behaves, and joined Arabic letters connect and change shape the way handwritten Arabic does, not just individual boxes side by side. Each bundled font is checked against its real glyph coverage, so what you see on screen is what ends up embedded in the PDF you download, and if a character has no glyph, the tool tells you while you're still typing, not after you download.

**Free, actually free.** No signup wall, no "3 free merges then pay," no watermark stamped across your output. It's free because it costs me almost nothing to run - static files on a CDN, no server to scale, no storage to pay for.

**Open source so you don't have to take my word for it.** You can inspect how PDkef handles files: PDF contents, typed text, signatures, and filenames stay on your device and are never uploaded for processing. The hosted site collects limited anonymous aggregate maintenance and performance signals, kept separate from document processing; it does not use accounts or cookies. MIT licensed, fork it, audit it, run it yourself.

**Fast, because the architecture stays lean.** The site is built with Astro in islands mode - the SEO content, FAQ, and how-to sections are plain static HTML with zero JavaScript, and the tool itself is a Preact island. That split keeps the page fast and keeps the surface area for bugs (and bloat) small.

## How it works

1. Open a tool at [pdkef.com](https://pdkef.com/), or pick one from the list above.
2. Select or drag-and-drop your PDF files.
3. Configure your options (e.g., reorder pages, pick a target file size).
4. Click the primary action button and download your processed files instantly.

All processing happens locally using browser-compatible PDF libraries (like [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) and `pdfjs-dist`); the app is a static site with no backend.

## Working on PDkef

You don't need any of this to use PDkef: every tool runs at [pdkef.com](https://pdkef.com/). This section is for working on the code.

Prerequisites:
- [Node.js](https://nodejs.org/) 22.12 or newer
- `npm` (comes with Node.js)

To run the development server:

```bash
# 1. Clone the repository
git clone https://github.com/shlomsh/pdkef.git
cd pdkef

# 2. Install dependencies
npm install

# 3. Start the development server
npm run dev
```

The site will be available at `http://localhost:4321`.

Additional commands:
```bash
npm run build    # Build the production site to dist/
npm run preview  # Preview the production build locally
npm run typecheck # Run TypeScript and Astro checks
npm run test     # Run the unit test suite
npm run test:e2e # Build and run browser release checks
```

## Tech stack

- [Astro](https://astro.build/) - static site generation (islands architecture; zero JS for the SEO content)
- [Preact](https://preactjs.com/) - interactive islands (the PDF tools themselves)
- [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) - client-side PDF manipulation
- [SortableJS](https://github.com/SortableJS/Sortable) - drag-and-drop reordering
- [pdfjs-dist (PDF.js)](https://github.com/mozilla/pdf.js) - page thumbnails and parsing

Offline support and installability come from a hand-written service worker (`public/sw.js`) and a static `public/manifest.webmanifest`, not a build plugin - no PWA plugin is used (see CLAUDE.md for why).

PDkef itself is MIT licensed; third-party components retain their own licenses. Browser runtime dependencies use a reviewed permissive allowlist: MIT, Apache-2.0, ISC, BSD-2-Clause, BSD-3-Clause, Zlib, and 0BSD. The exact inventory and notices are checked in CI; see `THIRD_PARTY_LICENSES.md`. PDF processing dependencies run locally; the hosted site separately includes Vercel Web Analytics and Speed Insights for the limited anonymous aggregate maintenance and performance signals described above.

See [CLAUDE.md](./CLAUDE.md) for architecture notes and the design standard. Work is tracked in Linear.

## Contributing

Code contributions, bug reports, and feature requests are always welcome! Whether you're fixing a typo, adding a new tool, or improving performance, your help is appreciated. 

If you'd like to contribute code:
1. Fork the repository.
2. Create a new branch for your feature or bug fix (`git checkout -b feature/my-new-feature`).
3. Make your changes and test them locally.
4. Commit your changes with clear messages (`git commit -am 'Add some feature'`).
5. Push to the branch (`git push origin feature/my-new-feature`).
6. Open a Pull Request.

If you find a bug or have an idea for a new feature, please [open an issue](https://github.com/shlomsh/pdkef/issues).
For a security problem, please use the private way described in [SECURITY.md](./SECURITY.md).

## License

MIT - see [LICENSE](./LICENSE).

## Credit

Built by [Shlomi Shemesh](https://github.com/shlomsh). If PDkef saved you a trip to some sketchy upload site, that's the whole point - feel free to star the repo, file an issue, or send a PR.
