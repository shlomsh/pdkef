# PDK-296 trial (throwaway, not product code)

## Stage 1: the stricter design

- `strict.js` (from `engine.js`): a mark may only touch text in a font whose widths are given, straight boxes and lines, and
  plain-colour shapes whose outline is elsewhere. Anything else throws `Fallback`: the page becomes its picture.
  Hidden text is dropped: invisible, off the page, or making no difference to how the page looks (covered, same colour).
  Letters on a marked line are moved to a 0.4 pt grid, one pixel of today's picture, so a gap tells no more than today.
- `gates.js` judges the saved page with pdf.js alone: every letter is where it was and none is under a mark, and nothing is
  drawn under a mark once the small pictures are left out. A refusal saves the page again as its picture.
- `bench.js`: `opts.loose` runs the first trial's engine without gates.
- Hostile files: `corpus/evil*`, 127 of them (35 from a second outside review). `node evil.cjs <out>` then `judge.py <out>`; `judge.py --blind` proves the judge
  catches every original. Ordinary files: `run.cjs`, then `tally.py` and `ordinary.py`. The judges use PDFium, poppler and
  pikepdf, nothing from the engine or pdf.js.
- `look.py <runs>`: does the page look the same outside the marks (forms drawn). `lost-letters.py <runs>`: letters gone
  outside the marks. What goes is off the page or covered (a printed box under a form's checkbox, for example).
- Result, 2026-12-30: 508 hostile saves, no leaks. Ordinary files: 125 of 144 marked pages stay real text; on 203 pages
  the largest visible difference outside the marks is 25 pixels at 144 dpi.
- `tall` and `hid-annot-bar-touch` show KEPT TEXT LOST: that text is covered on the original page.
- Run node scripts from a folder outside the repo, so Playwright finds its browser.

## Stage 2: speed

- The saved file is opened and drawn once, for the gates and for the app's check (`check2.ts`, a copy of `runCheck.ts` with
  doors for work already done). The original is read while the save works, and the next page is drawn ahead.
- `cold.cjs <jobs.json>`: one save and its check per fresh page, against today. Run it with nothing else running.
  `prof.cjs <url> <pages> trial|today`: where the time goes. `mem.cjs`: peak memory.
- `gate.cjs`: feeds the gates the 127 hostile files with nothing removed. 124 must be refused; the other three hide their
  secret outside the page's own text and drawings. Run it after any change to `gates.js`: a speed-up once made the gate read
  no letters at all, and every other test still passed.
- Result, 2026-12-30: 1 to 12 marked pages take 13% less to 4% more time than today; every page marked, 25 to 33% more. With
  the processor slowed four times: 4% less to 13% more. Peak memory is higher in most cases.
- Part of the gain (reading ahead, opening once) would speed up today's save too.

## The first trial

Go/no-go evidence for true Redact, 2026-12-30. `engine.js` rewrites a marked page, `bench.js` saves the same marks with
today's Redact and with the trial, and audits the result with pdf.js. `make-evil.py` builds files that hide a secret;
`scan.py` looks for it in the saved copies; `audit.py` and `sum.py` read the results with PDFium. Paths point at `/tmp/x`.

`mem.cjs <jobs.json> <out.json>` reads peak memory of the page's process, one save per fresh browser (`make-big.cjs` makes
the 99 and 296 page files; `view.py` opens a saved copy in PDFium).

**The engine leaks on five hand-made files an independent reviewer built (`corpus/evil-review/`), and the scans above miss
one of them.** `nowidths*` (a font without widths: the wrong letters go, the marked word stays), `t3-offset` and `t3-shapes`
(drawn letters away from their origin), `actualtext-bars` (hidden tag on removed bars), `reply` (a reply to a removed
comment). `strict.js` handles all of them.

Known gaps: WebKit, a real phone. A hidden letter whose font calls it a space is taken for a space.
The plan and numbers are linked from PDK-296.
