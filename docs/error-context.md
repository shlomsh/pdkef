# Errors carry enough context to act on

A guideline set by the owner on 2026-12-20, after a draft save ran out of memory (PDK-161) and the report
could not say how big the file was. Start with the questions, every time an error is looked at. "The rule"
is for writing a failure path. "Guiding the person" says what is built and what waits for data.

## The questions to ask about every error (owner, 2026-12-20)

Answer all of them, in this order, whenever an error is read, discussed, filed or fixed, and write the answers
in the ticket. "We do not know" is an answer, and it is also the next thing to fix.

1. **What did it do to the person?** What were they doing, what did they see, could they carry on? Look for
   signs of frustration: the same step tried again, the page reloaded, the file added again, no download after.
2. **Was anything lost?** Marks, page order, a file they had to find again, time spent. Say whether the
   work was kept, whether it could be brought back, and how we know.
3. **Whose fault was it?** Our code, a library, the file, the device, the browser or the network. If the
   report cannot tell these apart, that is a gap in the report, so see question 6.
4. **Can we reproduce it?** The exact steps, file kind, browser and device. If not, say what was tried and
   what is missing.
5. **What would make it better?** Prevent it, recover without the person noticing, keep their work, or tell
   them plainly what to do next. Fixing the crash is only one of these.
6. **What did the report not tell us?** Name each missing fact, and add it in the same piece of work or file
   a ticket for it. Never close an error as "cannot tell" without doing one of the two.

Reports are anonymous and are not tied to a person, so what happened to someone afterwards is
usually an estimate from counts around that time. Say so; never present it as known.

## The rule

A failure report should let us do two things: fix the bug, and let the person get on with their work.
When you add or change a failure path, attach the facts that are in scope there, and if you notice
another path that lacks them, add it to the list at the end of this file.

The facts worth having:

- The file: rough size, page count, how much was being read or written.
- The device: phone or computer, operating system, browser and its version, installed app or not.
- Its limits: device memory and free storage, where the browser tells us.
- The moment: which step failed and what the person had done before it.

Sizes and page counts travel only as bands, never exact numbers (owner, 2026-12-16;
`src/lib/telemetry/factBands.ts`). Never a file name, contents or text. The privacy page has to stay
true: check its wording when a new fact is added.

### Limits are never quiet (owner, 2026-12-20)

When someone hits a limit of what their device has (not enough memory, not enough disk, something that
stalls), we report it and tell them honestly: they reached a limit, based on what their device has right
now, with something they can do about it whenever there is something to suggest. Other errors that are
quiet today stay quiet.

Find out as early as we can, so nobody works for a long time and then loses it. Opening a file already
tries to store it, so a device that cannot keep the work is known before the first mark (PDK-163).

## How to add it: name the error

`reportError` takes only an error with a name of ours (PDK-243): a caught value does not compile, and
`npm run test:swallowed-errors` refuses one that slips through as `any`. The name says which job failed and why, so a list
of names reads as a list of what happened. Two ways to get one, both on the three pillars in
`src/lib/telemetry/diagnosedError.ts`: `DocumentError` (the person's file), `CodeError` (our code and the browser) and
`WorkError` (their changes and the on-device store).

**A caught error** goes through `src/lib/telemetry/failed.ts`. You name the job; the helper adds the cause:

```ts
} catch (err) {
  // SignExportOutOfMemory, SignExportCodeNotLoaded, SignExportFailed...
  reportError('sign_export', documentFailed('SignExport', err, { bytes, pages: known(pageCount), marks }), 'export');
}
```

**A case we can recognise ourselves** (a wait that ran out, a file that moved, a page that came out wrong) is its own class with its
own literal name. Never `constructor.name`: the build shortens it.

- Each pillar demands its facts: `bytes` and `pages` for a document, `asset` for code, `op` and `bytes` for saved work. One nobody can
  know there is written `'unknown'`, so leaving it out is a decision somebody can see.
- Ending in `Failed` means the cause has no name yet. When one shows up in production, add its word to `CAUSES`.
- A picked file is read only with `readPickedFile` (`src/lib/files/readPickedFile.ts`): it tells a file that moved from one that could
  not be read, and reports it.
- An error already ours keeps its name and gains the facts it lacked. A cancellation, a refused permission and a protected PDF pass
  through unreported, by name.
- The original stays as the `cause`, with its own stack. Facts with `bytes` or `pages` in their names are sent as bands.
- An uncaught error keeps the name it was thrown with (`reportUncaught`).

Every report also says, without the call site doing anything (`src/lib/telemetry/pageFacts.ts`): the browser and its version, the engine, cores,
memory, network, whether the page was visible or had been thrown away, which files were in hand and for how long, and
`timeline`, the chain of actions, steps and earlier failures with the second of each. An error that arrives with no stack is sent with
the stack of the code that reported it (`stack_from: reporter`).

Reading one, and what to do when it falls short: [error-triage.md](./error-triage.md).

## Guiding the person

Built (PDK-163, 2026-12-25, the owner's choice: a quick honest message first, bigger changes only if reports show a real
problem). When the browser says memory ran out (`isOutOfMemory`, `src/lib/telemetry/outOfMemory.ts`), Sign, Redact and Highlight
say so when a file fails to open or download, Compress when one file fails, and Merge when the merge or a file added to it does: the
size of the work, and the device's memory where the browser says it. It gives the facts and leaves the conclusion to the person, never
"use fewer files" or "use another device" (Shlomi, 2026-12-30). The same test names the report `*OutOfMemory`, so what is shown is counted. "Draft not saved" says to download before
closing the tab, in every tool. Not covered: Highlight's Share, a Compress photo set, and the other tools' own failure lines. A tab
the browser kills runs no code, so it shows nothing; only Redact and Highlight report it, when the same tab loads again (`RedactTabKilled*`, `HighlightTabKilled*`).

Waiting for data:

Out of memory on a large file: urge them to compress it before they go on. On a small file (tens of
kilobytes) compression cannot help, so the advice has to differ.

Open questions:

- **The threshold.** We have no size data yet. Size alone may not be enough: compression shrinks
  pages that are mostly pictures, and leaves a text or vector file as it was.
- **What compression costs today.** Every page becomes a picture, so single pieces of text can no
  longer be deleted. Compressing needs a lot of memory itself. The "Compress" button first stores the
  file on the device, which is what just failed. A compressed copy counts as a new file, so marks do
  not carry over.
- **Stop them or keep telling them.** A message that blocks, or one that stays until a save succeeds.
- **Other advice.** On a phone, use a computer for that file. On a computer, close other tabs and
  programs.
- **Fewer failures.** Since PDK-167 the file is stored once and a save writes only the edits, so a save
  no longer grows with the file. The first store, when a file opens, still needs room for all of it.

## What a report carries today

From a read of the code on 2026-12-20; nothing here was reproduced in a browser. PDK-243 (2026-12-24) replaced the
`PdfOpenFailed` / `PdfReadFailed` / `PdfExportFailed` names below with one per tool and job, and sends the device facts from page load.

- Carried: error name, frames, scrubbed message, step, tool, what the person did, phone or computer,
  browser and system family. Since PDK-162, browser version, device memory and free storage too, once a
  file is open; since PDK-168 in every tool (`useFileAccepted.ts` calls `environmentSteps.ts`).
- A slow but successful Redact save is a report too, named for its slowest step (`slow_save` in [maintenance-telemetry.md](./maintenance-telemetry.md)).
- A size reaches a report only through our own diagnosed errors. Since PDK-243 every
  caught error becomes one before it is reported (`documentFailed`, `codeFailed`, `workFailed` in
  `src/lib/telemetry/failed.ts`), named for the job and the cause, and carries its size and pages or says
  `unknown`. File counts travel in the page bands (`files`). Only an error nobody caught has no size of its own;
  its report still says which files were open.
- An editor open that passes 20 s is reported once, while it keeps going, and says who was at fault (PDK-144, `src/editor/workspace/stallFacts.ts`): `worker` is whether
  pdf.js's worker ever replied, and `probe` is how a tiny built-in PDF did in the same reader. `probe: opened` points at
  the person's file; `no_answer` or `failed` at our reader, how it reached the device, or the device. `probe_ms` and
  `elapsed_ms` against `away_ms` say how the device was doing.
- Since PDK-170 a message is cut only between whole facts, ending ` (+N more)`, and a report holds up to 24 facts (it was
  12, which Merge's report and the editor's slow open had both reached). A report also names up to three failures the
  page saw in the ten minutes before it, sent or dropped (`before`, `NotReadableError@render_preview_page:under_1m`):
  page-wide, since a report has no file identity to match on.
- Since PDK-170 a pdf.js open that runs out of time says what the network was doing (`codeLoadFacts.ts`): whether the
  code file it waited on had arrived and from where, its timings as bands, the browser's connection estimate and whether
  the offline copy was downloading. A file still downloading has no Resource Timing entry, and pdf.js's worker script
  has one on the page once loaded (both checked in Chromium on 2026-12-21; Safari and Firefox not checked), so
  `code_wait=pending` means it had not arrived. On a first visit the offline copy is registered after a tool's code
  loads, so `sw_copy` keeps asking for two minutes. `sw_copy=installing` does not cover downloads the running worker
  makes for a tool added later. Since 2026-12-21 the tools outside the editors (Compress, PDF to Image, Scan, the page
  grids and thumbnails, Redact's export, the protection check) also wait on pdf.js's own code within 60 s
  (`pdfjsImportDeadline.ts`): a stuck download fails as their open timing out, `stage=pdfjs_import`, step
  `deadline_pdfjs_import`, with these facts about pdf.js itself. Waits on other chunks (a tool's own code) have no time
  limit yet, so nothing reports them.
- Since 2026-12-21 Redact's `RedactPagesStalled` (Highlight's is `HighlightPagesStalled`; no page drawn for 30 s while some wait) says how the drawing stood
  (`useDrawnPages.ts`): `pages`, `wanted_pages`, `done_pages`, `waiting_pages`, `softer_pages`, `before_view_pages` and
  `in_view_pages` as bands (since 2026-12-31 also `in_view_waiting_pages`: 0 means only pages out of view were waiting; a page that failed to draw counts as done), `width_css`, `sized`, `dpr` and `limit_mb`. `sized: false` means the pages could not be
  costed: with `width_css: 0` the page was never measured on screen, a hang in our code; with a width, not every page size
  had been read from the PDF, and `sizes_read_pages` says how many had. None: the reader stopped answering, or every read
  failed, which `RedactReadPageSize...` reports by itself. Some: it is slow, or stopped part way. Pages done with some still
  waiting point at a slow device. Whether the file was restored is not carried: the `tool_file_accepted` event's `source`
  has it.
- Since PDK-242 a PDF whose page list cannot be rebuilt (`PdfPageListLost`) says what the file looks like: its `shape` and `roots`,
  whether it ends (`eof: false` is a download cut short), how many object streams pdf-lib could not read
  (`unread_object_streams`: the file may well open in pdf.js) and whether it `mentions_encrypt`.
- A full disk is reported like running out of memory. A closing page and a closed, blocked or lost store
  (`InvalidStateError`, `UnknownError` and the like) still send nothing.
- Low memory and low storage appear only as `mem_low` and `disk_low` steps, in every tool since PDK-168.
- A browser does not say that a picked file came from Drive, iCloud or a network folder. `modified: just_now` and a file
  that vanished while the others stayed (`others`) are hints, not proof. Checked 2026-12-20 in desktop Chromium and WebKit:
  a file deleted after it was picked fails as `NotFoundError` every time it is read whole, while a small piece of it can
  read as fine or empty, so the second look reads the whole file, up to 50 MB (`too_big` above). Clearing the file input
  does not cause it.
  Not checked on an iPhone. `cause: not_readable` with `again: ok` means the file is there but could not be read whole:
  look at its size and the device's memory first.

The privacy page promises that nothing in a note says who the person is or what is in their document (owner,
2026-12-20). Hold every new fact to that: no document name, no contents, nothing that could tie it to a person.
`docs/maintenance-telemetry.md` lists what a report holds and needs the new facts.

## Paths that lack context

Each has the size or page count in hand and does not send it. Ranked by judgement, not measured.

1. Done in PDK-162: draft save and recent-file cache (`src/lib/drafts/draftStore.ts`).
2. Done in PDK-162: export in Redact, Sign and Highlight, now through `documentFailed` (`src/lib/telemetry/failed.ts`).
3. Done in PDK-162 and PDK-168: hand-off to another tool. A failed `save_handoff` carries its size, and since
   PDK-168 so does reading the saved file back first (`read_handoff_bytes`, Redact and Sign).
4. Done in PDK-162: editor open (`src/editor/workspace/loadPdf.ts`), now through `documentFailed`: size, stage, and
   pages once known.
5. Done in PDK-168: Redact's delete preview and text readers (`useDeletePreviews.ts`, `useDeletableObjects.js`,
   `usePageTexts.ts`): size, page count, pages read.
6. Done in PDK-168: page rendering (`PdfPageCanvas.tsx`: page count; `PageGrid.tsx`: size and page count).
7. Done in PDK-168: Compress (`compressCallbacks.ts`): size, level, progress.
8. Done in PDK-168: Merge and Split builds: total size, file count, pages, progress. Merge reads each file once, when it is added, and builds and
   saves from those bytes (PDK-170), so only that first read can find a file gone. When it does (`MergeSourceFileGone`) it
   says since PDK-169 how and when the file arrived, whether a second read worked and whether the other files could be read.
9. Scan export: done in PDK-168 (size, photo count, progress). Still missing: Scan's per-photo steps
   (`scan_process_page` and the others in `src/tools/scan/`) carry no photo size or dimensions.
10. Done in PDK-168: opening a file in the page tools (Split, Edit Pages, PDF to Image: `useOpenPageDocument.ts`)
    sends the size since PDK-162, and the device facts since PDK-168.
11. Done in PDK-168: Image to PDF builds and Protect / Unlock (`buildImagesPdf.ts`, `security.js`): size, file
    count, pages where known.

The shared build seam (`usePreparedOutput.ts`) serves Split, Edit Pages, PDF to Image, Image to PDF and
Scan, so one wrapper there covers five tools.

## Limits people hit without help

From a reviewer's read of the whole app on 2026-12-20 (PDK-166). Checked against the code:

1. **Highlight: a failed Download shows nothing at all** (`PdfHighlightTool.tsx`, `if (!name) return`). We
   get a report; the person gets silence.
2. **Merge and Scan stop saving above 200 MB, and the person is not told why** (`MERGE_DRAFT_MAX_BYTES`
   in `draftStore.ts`). Since PDK-168 we are: `DraftTooLarge` (`src/lib/drafts/draftTooLarge.ts`), once per tool and page. It is our own limit, set as a starting number and never measured. The person sees
   "Draft not saved". The total is known as each file is added, so this can be said in advance.
3. **A large file on a slow device was called "corrupted"** after 20 seconds (`loadPdf.ts`). Fixed in PDK-144: the
   open keeps going and the card says what it waits for; from 50 MB it names the size (`slowOpen.ts`, a starting
   number, not measured).
4. **A page whose canvas cannot be made stays blank** (`PdfPageCanvas.tsx`, `!context`). Since PDK-168 it is
   reported (`PageCanvasRefused`, once per page canvas in Sign and Highlight), with the canvas size and pixel ratio.
5. **Compress Image draws a photo at full size first**, without the canvas limit other tools apply
   (`compressImage.js`). Where a browser hands back a blank canvas, the result could be a white photo. Not
   seen in a browser yet.

Reported by the reviewer, not checked: "Try again" or "the file may be damaged" shown for any failed
export or build (Redact, Sign, Compress, Protect, Image to PDF); Merge naming a file as unreadable when
memory ran out while reading it; pictures Compress silently leaves as they were; stalls we report but never
mention on screen. Sign and Highlight exports have a stall watch since PDK-168.

Open question: a write that fails as `UnknownError` is quiet, because a lost store has the same name. Some
browsers may use it for a full disk too. Find out before trusting that silence.
