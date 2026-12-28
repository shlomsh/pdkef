# Why Redact's Blur is made up

Shlomi, 2026-12-28: that blurred words can't be recovered must be something we are sure of and promise, just like Whiteout,
Delete and Blackout.

## What was wrong

Until then a Blur box blurred the page's own pixels. The saved page held no text, but the smudge was computed from the words,
in a way anyone can repeat. An attacker who knows the form saves each digit at each position with the same tool, then looks
for the number whose blur fits the file best.

Forty random nine digit numbers in Helvetica, saved with `redactPdf` and read back from the saved JPEG alone (digits right by
luck: 10%):

| Type size, box height | 0.08 (lightest) | 0.18 (default) | 0.28 (strongest on the slider) | 0.55 (strongest ever stored) |
| --- | --- | --- | --- | --- |
| 8 pt, 11 pt | 40 of 40 | 1 of 40, 48% of digits | 0 of 40, 17% | 0 of 40, 14% |
| 11 pt, 15 pt | 40 of 40 | 6 of 40, 74% of digits | 1 of 40, 41% | 0 of 40, 12% |
| 16 pt, 21 pt | 40 of 40 | 40 of 40 | 38 of 40 | 0 of 40, 21% |

The attack knew the font and where the number starts. It used plain least squares; a better one would do better. So a
stronger blur only makes it harder, and looking unreadable proves nothing.

## What it does now

`src/tools/redact/lib/madeUpBlur.ts`, for the screen and the saved file alike:

1. Every blur's spot is emptied, before any of them is painted.
2. The spot is filled with the colours around it.
3. Where the surroundings look like paper, made-up marks are drawn (`madeUpMarks.ts`), from the cover's id and size alone.
   They are bars, not letters, so a light blur never shows a word or number that was not there.
4. That is blurred at the chosen strength and cut to the box or stroke.

The saved file therefore does not depend on what was covered, which is exactly what Blackout offers. The guard
`coverHidesAll.browser.test.ts` checks it literally, for every cover: pages that differ only under it save to the same bytes.
The same attack on the new files gets 8% to 12% of digits right, which is luck.

What every cover still tells is where it is and how large. A box drawn tightly round a name shows about how long it is, in
Blackout as in Blur.

## What it costs

A face or another part of a photo becomes a soft patch in the colours around the box, with none of its own. Keeping even a
coarse average would be a trace, and the promise would need an exception.
