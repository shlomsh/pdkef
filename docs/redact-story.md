# The Redact page's scroll story

**Status:** built on the English `/redact/` page, 2026-12-26 (PDK-266). It replaced the video poster, the
birthday-cake brush picture and their two rows of text.
**Source:** [`RedactStory.astro`](../src/components/tool-page/RedactStory.astro) (markup and the one small
script), [`redactStory.css`](../src/components/tool-page/redactStory.css) (shapes, colours, layout) and
[`redactStoryTimeline.ts`](../src/site-lib/redactStoryTimeline.ts) (when each thing happens).

## The story

1. **The sky.** The hoopoe's crest opens feather by feather, his bill taps the switch twice,
   "It still works." lights, and his sunglasses drop. The switch and the Wi-Fi signal show the visitor's
   real connection the whole time.
2. **The seat in front.** The sky shrinks and turns out to be a film on an airplane seat. The cabin
   dims, a play button lands on the picture, a ten-second silent cut of the video plays behind it, and
   "Watch how it works" plays the full one in place. The play button and the bar are both citron, and
   nothing else in the dark is, because the video is the one thing to press here.
3. **The tray.** We look down, then it swings open towards us and lands with a small bounce. Looking down
   comes first: hung from the seat, the tray opened under the window's edge and nobody saw it. On it lies
   a boarding pass in an open envelope, DRAFT stamped across it. "Hide the watermark. Keep the document."

One thing moves at a time, and every line of text sits in a pause. Scroll is the only clock, as in
[The O](./home-the-o.md), whose hazards section applies here too.

## Why an envelope

The brush earns its place only where a box fails. The watermark sits so close to the boarding pass that
a box over it covers the pass as well, while the brush follows the word. (A signature or a note fits a
box, so they did not make the case.)

## It shows what the tool does

The steps were run in the real tool on the same picture before they were drawn: Whiteout's box starts on
Auto; Brush has a Size; the brush paints white; and Auto on the finished stroke takes the colour around
it. If the tool changes, change the story. The page's words are in the same order.

## Day or night

The sky is the visitor's own: sun and clouds that move with the scroll over the site's own teal by day, moon and stars by night, from their
clock with the home page's `skyAt` (its golden hour counts as day). The idea is offline, safe, fast and
private; the night is only one of its two skies. Day is what the static page shows until the script sets
`data-sky` on `<html>`. The sun is the moon without its craters, and `--color-primary` is deep enough
for the white and citron words, so nothing else changes. The day was sky blue for its first hours; Shlomi took it
back because the blue is not in the theme. On the dev server `?sky=day` or `?sky=night` shows either.

## Colours

Theme tokens only. The envelope is citron, the Redact tile's colour, with the primary-tint lining. The
hoopoe is the logo's own file, read at build time.

## Two layouts and a still one

Tall and wide layouts, both in `--u`, one design pixel at 390 and at 1440 wide; text stops shrinking at
15px. With reduced motion, without scroll timelines, or in a window under 540px tall (a phone held sideways) the scenes stand one
under the other, finished, with the brush halfway along the word.

## Offline

The scroll never turns the switch: the first build did, so the scene looked the same with Wi-Fi on or off.
When the connection drops, the switch turns, the Wi-Fi goes out arc by arc, and coming back online
reverses it, wherever the scroll stands. Offline the short clip still plays, and the
button under it says the demo video needs Wi-Fi and the PDF does not.

Few people turn their connection off because a page asks, so the scene helps:

- **It names what they have.** A phone reads "Turn on airplane mode", a computer (a mouse, by media query)
  "Turn off your Wi-Fi", with a Wi-Fi switch that is on until the Wi-Fi goes.
- **The switch answers a press.** It springs back and says where theirs is
  ([`offlineHint.ts`](../src/site-lib/offlineHint.ts), by system).
- **It leads to the tool.** "Choose file" goes up to the tool with the file picker open. It is outlined while
  online, so nobody has to touch their Wi-Fi, and solid once "You're offline. Now open a PDF." is true.

That heading shows only when a worker controls the page (MEM-39), or on the dev server. This page does not
also render `OfflineProof`, nor the small airplane line above it.

## The questions

Below the story the FAQ goes back to its sky, with one big line, "Offline. Safe. Fast. Private."
([`ToolQuestions.astro`](../src/components/tool-page/ToolQuestions.astro), styled by `toolQuestions.css`;
`sky.css` holds what it shares with the story). It began here and every tool page now has it, so its script
sets day or night for the story too. All answers start folded: eleven open ones, about 680 words, read as a
wall, and Sign & Fill's 23 were nine phone screens. They are native `<details>`, so the text stays in the
static HTML and folding needs no script. Past twelve questions the list shows eight, with the rest behind one
more fold; on a wide screen a list of eight or fewer gets a smaller sky, so the section is not taller than its list. The big line is English; in another language the heading takes its place. The stars keep off the
words, and on a wide screen the heading stays in view and stops above the sun or moon. Guide pages keep
`ToolFaqCard`.

## Hazards met here

- Safari draws a sliver of a panel turned exactly 90 degrees, so the latch and the tray are also hidden
  while edge-on.
- Playwright's headless WebKit paints the opening tray as a slanted parallelogram. Safari on iOS paints the
  perspective right, so judge the tray in the Simulator.
- The button lies behind the sky for a third of the story. It takes no presses there
  (`pointer-events`), but stays in the tab order, and focus from a keyboard scrolls to its scene.
- The clip is fetched whole as the sky arrives and played from memory, because the first scene asks people to go
  offline before they reach it, and a video tag's own requests come in pieces the worker cannot keep. Never
  with data saving on, never at page load or before the first scroll (the video element is only put on the page
  then, so a crawler that renders a tall window finds none), and it stays out of the precache
  (`/images/redaction-guide/` is a runtime-only folder).
