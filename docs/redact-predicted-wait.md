# Redact's predicted wait (PDK-300)

**The measure** (Shlomi, 2026-12-30): how long a save will take, predicted before it starts. It decides who gets pages drawn
ahead of Download. Most people never wait, so most people must never pay for it in battery, memory or a slower page.

`hooks/useDrawAhead.ts` draws by it. Every save also reports what was predicted, whoever drew ahead or not.

| Part | File |
| --- | --- |
| Every number | `src/tools/redact/lib/preWarmPolicy.ts` |
| The drawing | `src/tools/redact/hooks/useDrawAhead.ts`, `lib/pagesAhead.ts` (which pages), `lib/quietMoment.ts` (when) |
| The functions, with no number of their own | `src/tools/redact/lib/predictedWait.ts` |
| Saves seen in production, and how many the policy may get wrong | `src/tools/redact/lib/preWarmPolicy.test.ts` |
| The report: `tool_save` | `src/tools/redact/lib/saveEvent.ts`, [maintenance-telemetry.md](./maintenance-telemetry.md) |

The progress bar has weights of its own (`saveWork.ts`), so tuning this never moves the bar.

## The two mistakes

- **Missed:** a save on a computer took over 4 seconds and `pre_warm` was not `yes`. The person waited.
- **Wasted:** `pre_warm` was `yes`, nothing was drawn ahead (no `ahead_used`) and the save took 4 seconds or less; or the person marked and never saved.
  A save that used pages drawn ahead is quick because of them. Never count it as wasted.

A wasted one costs somebody who had no problem, so it weighs more than a missed one.

## Tuning

1. Read at least two weeks, one policy version at a time. Leave out `hidden` saves, Indonesia and Turkey (many quick saves), and Linux from the United
   States (our own release checks). Count page loads as well as saves: one person saving five times is one case.
2. **Under 30 page loads with a slow save, change no number.** Add rows and say what is still unknown.
3. Add a row to `SEEN_SAVES` for each kind of save the policy got wrong. Counts come as bands: take the fewest pages and marks of the band for a slow save and the most for a quick one, so the row cannot flatter the policy. Never write a real count, or anything that could tell a person or a file apart.
4. Change the numbers in `preWarmPolicy.ts`, raise `version`, and say above them what they were fitted to.
5. Set `WRONG` to what the new policy gets wrong. A number goes up only together with the rows that explain it. What counts as slow (4 seconds) and where is fixed in the test, so moving `startAboveMs` or `devices` never improves the score.
6. `npx vitest run src/tools/redact/lib/preWarmPolicy.test.ts src/tools/redact/lib/predictedWait.test.ts`

The first number to learn is `speed.typicalPageMs`: the middle `page_ms` of desktop saves that took what was predicted. Until it is set,
a first save on a slow computer is always missed. If slow first saves do not show a higher `page_ms` than quick ones, drawing on screen does not
tell a computer's speed: say so, and drop it.

```sql
SELECT properties.policy AS policy, properties.predicted_from AS speed_from, properties.pre_warm AS pre_warm, properties.predicted AS predicted,
  properties.took AS took, properties.page_ms AS page_ms, properties.pages AS pages, properties.marked_pages AS marked, properties.elements AS elements,
  properties.blur AS blur, count() AS saves, uniq(distinct_id) AS page_loads
FROM events
WHERE event = 'tool_save' AND properties.policy IS NOT NULL AND timestamp > now() - INTERVAL 14 DAY AND toString(properties.hidden) = 'false'
  AND ifNull(toString(properties.reused_pages), '0') = '0'
  AND properties.ahead_used IS NULL
  AND ifNull(toString(properties.$geoip_country_code), '') NOT IN ('ID', 'TR')
  AND NOT (properties.os = 'linux' AND ifNull(toString(properties.$geoip_country_code), '') = 'US')
GROUP BY policy, speed_from, pre_warm, predicted, took, page_ms, pages, marked, elements, blur ORDER BY saves DESC LIMIT 200
```

A page whose picture an earlier save made is not drawn again (`reused_pages`, PDK-301), so it is left out of the prediction, and such a save teaches the speed
nothing. The query above leaves such saves out, and those that used pages drawn ahead (`ahead_used`): their `predicted` is the wait there would
have been without them, but their `took` says nothing of it.

A copy made again without its file details is predicted from the first copy of the same press, and reads as `last_save`.

What was drawn for nothing is on `tool_left`: `ahead_drawn` pages and `ahead_ms`, on a last one whose `reached` is not `saved`. On `tool_save`, `ahead_drawn` less
`ahead_used` is what an edit made useless.

## How pages are drawn ahead

- **Who:** `decidePreWarm` says `yes` for the marks as they are now. For anybody else nothing runs, not even a listener. Not a file with something deleted, one saved
  as pictures only, or a PNG or JPG.
- **When:** after `ahead.quietMs` with no press, key, scroll or edit and the tab in view. A touch makes it stand still at its next small step; an edit, an undo or a save ends
  the run at once, and the next one starts from what then has no picture.
- **Which:** one page at a time, first page first. The page of the last edit is left for the save, or every mark on it would draw it again. So is a page with a whiteout
  whose colour is not read yet.
- **Where it goes:** the store the saves already use (`pictureStore.ts`, PDK-301), within its limit, under its rule: the same bytes and exactly the same marks. Just before a
  kept picture goes into a file, `sameMarks` compares the marks themselves once more; a difference draws the page again and sends `RedactPictureOutdated`, expected never.
- `ahead` has no part in the prediction, so changing `quietMs` alone needs no new `version`.
