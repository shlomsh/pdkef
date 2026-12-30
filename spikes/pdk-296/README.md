# PDK-296 trial (throwaway, not product code)

Go/no-go evidence for true Redact, 2026-12-30. `engine.js` rewrites a marked page, `bench.js` saves the same marks with
today's Redact and with the trial, and audits the result with pdf.js. `make-evil.py` builds files that hide a secret;
`scan.py` looks for it in the saved copies; `audit.py` and `sum.py` read the results with PDFium. Paths point at `/tmp/x`.

`mem.cjs <jobs.json> <out.json>` reads peak memory of the page's process, one save per fresh browser (`make-big.cjs` makes
the 99 and 296 page files; `view.py` opens a saved copy in PDFium).

**The engine leaks on five hand-made files an independent reviewer built (`corpus/evil-review/`), and the scans above miss
one of them.** `nowidths*` (a font without widths: the wrong letters go, the marked word stays), `t3-offset` and `t3-shapes`
(drawn letters away from their origin), `actualtext-bars` (hidden tag on removed bars), `reply` (a reply to a removed
comment). Not fixed on purpose: they are the first cases for stage 1.

Known gaps: brush strokes, shared fields, radio groups, WebKit, text hidden under an unmarked bar.
The plan and numbers are linked from PDK-296.
