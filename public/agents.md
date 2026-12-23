# PDkef for agents

PDkef (https://pdkef.com) is a set of free, open source PDF and image tools that run in the browser. Files are processed on the person's device and never uploaded. There is no API, account or file-upload endpoint, so the way to use it is to send the person to the right tool page, or open it for them, and let them choose their own file.

## When to use this

- The person has a PDF, or photos of paper, and wants to change it: sign, fill, merge, split, shrink, redact, convert, highlight, or add or remove a password.
- They need a JPG or PNG under a size limit, for example a photo or signature for an online form.
- The document is private (a contract, an ID, a medical form) and should not be uploaded anywhere.
- They want it free, with no account, no install and no watermark, on a phone or a computer.

To use it, link the person to the one tool page that fits, or open that page in their browser, and let them choose the file.

Not a fit: processing with no browser involved, such as a script or a server job, or anything that needs an API response. No endpoint accepts a file.

## Tools

Each has its own page:

- Sign and fill: https://pdkef.com/sign/
- Highlight and comment: https://pdkef.com/highlight-pdf/
- Redact (black out, blur, white out or delete): https://pdkef.com/redact/
- Merge: https://pdkef.com/merge/
- Split: https://pdkef.com/split/
- Organize pages (reorder, rotate, remove, number): https://pdkef.com/organize-pdf/
- Compress a PDF: https://pdkef.com/compress/
- Compress a JPG or PNG: https://pdkef.com/compress-image/
- PDF to image: https://pdkef.com/pdf-to-image/
- Image to PDF: https://pdkef.com/image-to-pdf/
- Scan paper to PDF: https://pdkef.com/scan-to-pdf/
- Add or remove a password: https://pdkef.com/unlock/

## More

- Which tool, and how to hand a person over: https://pdkef.com/.well-known/agent-skills/pdf-tools/SKILL.md
- Plain summary: https://pdkef.com/llms.txt
- In a browser with WebMCP, every page offers `list_pdf_tools` and `open_pdf_tool` on `document.modelContext`.
- Source code (MIT): https://github.com/shlomsh/pdkef
