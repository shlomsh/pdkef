# PDkef for agents

PDkef (https://pdkef.com) is a set of free, open source PDF and image tools that run in the browser. Files are processed on the person's device and never uploaded. There is no API, account or file-upload endpoint, so the way to use it is to send the person to the right tool page, or open it for them, and let them choose their own file.

Tools, each with its own page:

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

- Which tool, and how to hand a person over: https://pdkef.com/.well-known/agent-skills/pdf-tools/SKILL.md
- Plain summary: https://pdkef.com/llms.txt
- In a browser with WebMCP, every page offers `list_pdf_tools` and `open_pdf_tool` on `navigator.modelContext`.
- Source code (MIT): https://github.com/shlomsh/pdkef
