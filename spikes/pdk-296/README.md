# PDK-296 trial (throwaway, not product code)

Go/no-go evidence for true Redact, 2026-12-30. `engine.js` rewrites a marked page, `bench.js` saves the same marks with
today's Redact and with the trial, and audits the result with pdf.js. `make-evil.py` builds files that hide a secret;
`scan.py` looks for it in the saved copies; `audit.py` and `sum.py` read the results with PDFium. Paths point at `/tmp/x`.

Known gaps: brush strokes, shared fields, radio groups, WebKit, memory, text hidden under an unmarked bar.
The plan and numbers are linked from PDK-296.
