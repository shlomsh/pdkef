# Redact data view (PDK-281)

What to read from `tool_document` and `tool_browser` ([maintenance-telemetry.md](./maintenance-telemetry.md)), one entry for
each chart of the [Redact dashboard](https://eu.posthog.com/project/346713/dashboard/1251915). A document is one `distinct_id` of
`tool_document`, a browser one of `tool_browser`. "Own file" is any `source` on `opened` but `practice`,
`restore` and `recent` (none at all is a file opened from the system's Open with), which leaves out the practice letter and work
already saved before this began. The per-visit numbers from before counted only `pick`, `drop` and `paste`. A week shows its full rate only after seven more days.

## PostHog's own reports

| Chart | Report |
| --- | --- |
| Where do people drop off, over all their visits? (`VfGolKwP`) | Funnel steps, `tool_visitor` (`tool` redact), `tool_browser` `opened` (not `practice`), `tool_action` `add`, `tool_browser` `finished` (not `practice`), window 90 days, from December 30, 2026, 16:23, when `tool_action` began. Someone whose marks all came from reopened saved work never sends `add`, so they stop at "Opened a file" |
| How many of the files people open get downloaded? (`Chgx2kPg`) | Funnel steps, `tool_document` `opened` (own file), `used`, `finished`, window 90 days, breakdown `device`, from December 27, 2026 |
| Where do people drop off on their first visit? (`BJ9XGj5R`), and the same by device (`BEtCHYyn`) | Funnel steps, `tool_page_viewed` with `newtool` (redact), `tool_file_accepted` (not `practice` or `restore`), `tool_first_edit` and `tool_result_ready` (neither `practice`), 28 days |
| Does the page get more people to open a file on their first visit? (`XDg4rAZi`) | The same funnel's first two steps by day, with releases as annotations |
| Main number: finished within 7 days | Funnel, historical trend by week, `tool_document` `opened` (own file) then `finished`, window 7 days |
| Which step loses them | Funnel steps, `opened` (own file), `used`, `pressed`, `finished`, window 7 days, breakdown `device` |
| Do people come back with a file | Retention by week, first time, `tool_browser` `opened` (own file) to the same |

**Conversion is read from two funnels** (Shlomi, December 30, 2026), and PostHog does the counting in both; the browser holds nothing back.

- Up to opening a file there is no document yet, so "over all their visits" counts each person once per step, and a step reached on any later visit counts. It can't go
  further back than `tool_visitor`: before, a visit without a file carried nothing that ties it to the next one.
- From opening a file on, the key is person, document and tool together, which is the id of `tool_document`. Coming back to the same file continues its journey; another
  person, file or tool is another one. The document is known by its contents, so a rename keeps it and an edited file is new.
- Group in the query, never when sending. `tool_browser` carries the person (`distinct_id`), `document` and `tool` as separate fields on `opened` and `finished`; for `used`, join
  its `document` to `tool_document`'s `distinct_id`.

Off the dashboard since December 30, 2026, still saved, as they repeat others: "Main number", "Which step loses them", "Which way of hiding is most useful?", "Which types of elements did they use?",
"How long did finished documents take?" and "How many elements did they place?". Save times have [their own dashboard](https://eu.posthog.com/project/346713/dashboard/1262550).

"On their first visit" counts people too, though its events carry one id per page load: `newtool` is sent once per browser and tool, on its first opening, so each
person is one page load. Reloads, reopened saved work and later visits are therefore out, and someone who finishes only on a later visit reads as a drop: 2 of the 88
who finished in the first two and a half days of `tool_browser` (read December 29, 2026). It works for every tool by changing `tool`; one without edits skips that step.

The first weeks of "Do people come back with a file" take people who knew Redact before for new ones: filter `since` to `first` and `day` for only new ones.
It counts a return with the same file picked again; the exact count, with another document, needs `properties.document` in SQL.

## SQL

Titles and labels carry no running number (Shlomi: confusing): order the rows by an index that is not shown.

PostHog's time-to-convert bars are of equal width, and it has no report for the others. `{filters}` stands for the chart's own dates.

**How long finished documents took**, by the clock, from first opening to first finished file, over 90 days. No wait of 7 days and only finished
ones, so long times show up as days pass. `people` are browsers: one person with many documents counts once in each bar.

```sql
SELECT tupleElement(row, 2) AS time, tupleElement(row, 3) AS documents, tupleElement(row, 4) AS people FROM (SELECT arrayJoin([
  tuple(1, 'Under 30 sec', countIf(secs <= 30), uniqIf(person, secs <= 30)),
  tuple(2, '30 to 60 sec', countIf(secs > 30 AND secs <= 60), uniqIf(person, secs > 30 AND secs <= 60)),
  tuple(3, '1 to 2 min', countIf(secs > 60 AND secs <= 120), uniqIf(person, secs > 60 AND secs <= 120)),
  tuple(4, '2 to 3 min', countIf(secs > 120 AND secs <= 180), uniqIf(person, secs > 120 AND secs <= 180)),
  tuple(5, '3 to 4 min', countIf(secs > 180 AND secs <= 240), uniqIf(person, secs > 180 AND secs <= 240)),
  tuple(6, '4 to 5 min', countIf(secs > 240 AND secs <= 300), uniqIf(person, secs > 240 AND secs <= 300)),
  tuple(7, '5 to 10 min', countIf(secs > 300 AND secs <= 600), uniqIf(person, secs > 300 AND secs <= 600)),
  tuple(8, '10 to 15 min', countIf(secs > 600 AND secs <= 900), uniqIf(person, secs > 600 AND secs <= 900)),
  tuple(9, '15 to 60 min', countIf(secs > 900 AND secs <= 3600), uniqIf(person, secs > 900 AND secs <= 3600)),
  tuple(10, '1 to 3 hours', countIf(secs > 3600 AND secs <= 10800), uniqIf(person, secs > 3600 AND secs <= 10800)),
  tuple(11, '3 to 24 hours', countIf(secs > 10800 AND secs <= 86400), uniqIf(person, secs > 10800 AND secs <= 86400)),
  tuple(12, '1 to 3 days', countIf(secs > 86400 AND secs <= 259200), uniqIf(person, secs > 86400 AND secs <= 259200)),
  tuple(13, '3 to 7 days', countIf(secs > 259200 AND secs <= 604800), uniqIf(person, secs > 259200 AND secs <= 604800)),
  tuple(14, 'Over 7 days', countIf(secs > 604800), uniqIf(person, secs > 604800))]) AS row
FROM (SELECT distinct_id AS person, toString(properties.document) AS doc, minIf(timestamp, properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS started,
    minIf(timestamp, properties.stage = 'finished') AS done, dateDiff('second', started, done) AS secs
  FROM events WHERE event = 'tool_browser' AND {filters} GROUP BY person, doc
  HAVING countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) > 0 AND countIf(properties.stage = 'finished') > 0)
WHERE secs >= 0) ORDER BY tupleElement(row, 1)
```

**How long do the slowest saves take?** The 90th percentile wait in seconds, from `tool_operation_started` to `tool_result_ready` of one page load, over 90 days:
each day alone, and the last 7 days together. A day has about 60 saves, so a few heavy documents move it; read the 7-day line. Time in a background tab is
inside the wait. Indonesia and Turkey are left out, as in PDK-249. The flat line is 7 to 21 December, before the slowdown. When a release that can change save times
goes live, mark it with an annotation on this chart (insight 8689007). Old tabs keep old builds alive, so judge a release by `build` as well.
It is drawn from December: a few very slow saves in November flattened the rest.

```sql
SELECT day, round(quantileIf(0.9)(wait, days_later = 0), 1) AS that_day, round(quantile(0.9)(wait), 1) AS last_7_days, countIf(days_later = 0) AS saves
FROM (SELECT toDate(ready) + toIntervalDay(days_later) AS day, days_later, wait
  FROM (SELECT timestamp AS ready, event, lagInFrame(event) OVER w AS previous, dateDiff('millisecond', lagInFrame(timestamp) OVER w, timestamp) / 1000 AS wait,
      arrayJoin([0, 1, 2, 3, 4, 5, 6]) AS days_later
    FROM events WHERE event IN ('tool_operation_started', 'tool_result_ready') AND {filters} AND properties.spike IS NULL
      AND position(toString(properties.$current_url), 'https://pdkef.com/') = 1 AND position(toString(properties.$pathname), '/redact/') > 0
      AND toString(properties.$geoip_country_code) NOT IN ('ID', 'TR')
    WINDOW w AS (PARTITION BY distinct_id ORDER BY timestamp, event ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING))
  WHERE event = 'tool_result_ready' AND previous = 'tool_operation_started')
WHERE day <= today() AND day >= toDate('2026-12-01') GROUP BY day ORDER BY day LIMIT 1000
```

**How long a save takes, and why some are slow** (five tiles, 7 days, their SQL is in PostHog). They count saves, without Indonesia and Turkey like the chart above.

| Chart | Insight | What it answers |
| --- | --- | --- |
| How long do saves take? | `yOqqSfdI` | Ten time buckets, desktop and phone (with tablets) |
| Do the slow saves make sense? | `QeZ60EUr` | Share over 4 s by the first that fits: over 50 pages, 11 to 50, a file over 10 MB, 4 GB of memory or less, nothing unusual |
| How long do saves take, by device and number of pages? | `64IVvkkR` | The buckets for each device and document length |
| Which step makes slow saves slow? | `0oYq67yj` | From the `slow_save` reports with `t_render`: how many saves each step alone held for over 1 s |
| Every slow save, one by one | `KsvTwcXX` | Each save over 4 s with its document, device, slowest part and build |

- The wait runs from `tool_operation_started` to `tool_result_ready` of one page load, less the time from a held check to `tool_hold_answer`, and is kept inside the
  `ms` band the page measured itself. Pages, size and memory come from the last `tool_file_size` before the save.
- A `slow_save` report joins its save on `distinct_id` within 5 seconds. Its `tool` is the page's path (`/redact/`), so filter on `step`, never on `tool = 'redact'`.
- `tool_save` has one row per copy with its time, slowest step, document, pages with something hidden and elements (maintenance-telemetry.md), from the day it went live. Its `marked_pages` counts pages with any element; the reports' `covered_pages` counts pages turned into pictures, so a page with only a deletion is not in it.

**Slow, or gave up**, by the clock. Documents opened over 7 days ago.

```sql
SELECT ['Under 5 min', '5 to 30 min', '30 min to 3 hours', '3 to 24 hours', '1 to 3 days', '3 to 7 days', 'Not finished in 7 days'][step] AS time, documents
FROM (SELECT multiIf(isNull(done) OR secs > 604800, 7, secs <= 300, 1, secs <= 1800, 2, secs <= 10800, 3, secs <= 86400, 4, secs <= 259200, 5, 6) AS step, count() AS documents
FROM (SELECT started, done, dateDiff('second', started, done) AS secs FROM (
  SELECT distinct_id, minIf(timestamp, properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS started,
    if(countIf(properties.stage = 'finished') > 0, minIf(timestamp, properties.stage = 'finished'), NULL) AS done,
    countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS own
  FROM events WHERE event = 'tool_document' AND timestamp >= now() - INTERVAL 60 DAY GROUP BY distinct_id)
  WHERE own > 0 AND started < now() - INTERVAL 7 DAY)
GROUP BY step) ORDER BY step
```

**Time on screen**, all visits of a finished document added up. Another tab stops the clock; a page left open in view does not. Bars count documents, not people.

```sql
SELECT ['Under 30 sec', '30 to 60 sec', '1 to 2 min', '2 to 3 min', '3 to 4 min', '4 to 5 min', '5 to 10 min', '10 to 15 min',
    '15 to 60 min', 'Over 1 hour'][step] AS time, countEqual(steps, step) AS documents
FROM (SELECT steps, arrayJoin(range(1, 11)) AS step
FROM (SELECT groupArray(multiIf(seen <= 30, 1, seen <= 60, 2, seen <= 120, 3, seen <= 180, 4, seen <= 240, 5, seen <= 300, 6,
    seen <= 600, 7, seen <= 900, 8, seen <= 3600, 9, 10)) AS steps
FROM (SELECT distinct_id, sum(toFloat(properties.seen)) AS seen, countIf(properties.stage = 'finished') AS done,
    countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS own
  FROM events WHERE event = 'tool_document' AND timestamp >= now() - INTERVAL 60 DAY GROUP BY distinct_id)
WHERE done > 0 AND own > 0)) ORDER BY step
```

**Where unfinished ones stopped.** `marks` on the last `left` tells work taken back.

```sql
SELECT ['Never marked anything', 'Marked, never pressed Download', 'Marked, then took it all back', 'Pressed Download, got no file'][step] AS stopped, documents
FROM (SELECT multiIf(pressed > 0, 4, used > 0 AND marks = '0', 3, used > 0, 2, 1) AS step, count() AS documents
FROM (SELECT distinct_id, countIf(properties.stage = 'finished') AS done, countIf(properties.stage = 'pressed') AS pressed, countIf(properties.stage = 'used') AS used,
    argMaxIf(toString(properties.marks), timestamp, properties.stage = 'left') AS marks,
    countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS own, min(timestamp) AS started
  FROM events WHERE event = 'tool_document' AND timestamp >= now() - INTERVAL 60 DAY GROUP BY distinct_id)
WHERE done = 0 AND own > 0 AND started < now() - INTERVAL 7 DAY GROUP BY step) ORDER BY step
```

**Does finishing the first one matter.** Share that opened another document in each of the 4 weeks after the first. Over 90 days.

```sql
SELECT concat('Week ', toString(w)) AS week, if(done, 'Finished their first', 'Did not finish it') AS first_document,
  round(100 * countIf(arrayExists(t -> t >= started + toIntervalDay(7 * w) AND t < started + toIntervalDay(7 * w + 7), opens)) / count()) AS came_back_percent, count() AS people
FROM (SELECT started, done, opens, arrayJoin([1, 2, 3, 4]) AS w FROM (
  SELECT b, min(opened) AS started, argMin(finished, opened) AS done, groupArray(opened) AS opens FROM (
    SELECT distinct_id AS b, toString(properties.document) AS doc,
      minIf(timestamp, properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS opened,
      countIf(properties.stage = 'finished') > 0 AND minIf(timestamp, properties.stage = 'finished') <= opened + toIntervalDay(7) AS finished,
      countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS own
    FROM events WHERE event = 'tool_browser' AND {filters} GROUP BY b, doc HAVING own > 0)
  GROUP BY b))
WHERE started < now() - toIntervalDay(7 * w + 7) GROUP BY w, done ORDER BY w, first_document
```

**New and returning**, people a week by the month they first used Redact, over 180 days. An id lasts 90 days, so nobody shows as older than that.

```sql
SELECT week, formatDateTime(first_month, '%Y-%m') AS first_used, count() AS people
FROM (SELECT distinct_id, toStartOfMonth(min(timestamp)) AS first_month, arrayJoin(groupUniqArray(toDate(toStartOfWeek(timestamp)))) AS week
  FROM events WHERE event = 'tool_browser' AND properties.stage = 'opened' AND {filters} GROUP BY distinct_id)
GROUP BY week, first_used ORDER BY week, first_used
```

**Which way of hiding.** Documents that used each, and the share finished, once or repeated on other pages, over 28 days.

```sql
SELECT kind AS way_of_hiding, countIf(repeated = 0) AS used_once, round(100 * countIf(repeated = 0 AND done) / nullIf(countIf(repeated = 0), 0)) AS once_finished_percent,
  countIf(repeated = 1) AS repeated_on_pages, round(100 * countIf(repeated = 1 AND done) / nullIf(countIf(repeated = 1), 0)) AS repeated_finished_percent
FROM (SELECT d, tupleElement(k, 1) AS kind, tupleElement(k, 2) AS repeated, done FROM (
  SELECT distinct_id AS d, countIf(properties.stage = 'finished') > 0 AS done,
    countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS own,
    arrayJoin(arrayMap(x -> tuple(x, if(has(groupUniqArrayIf(toString(properties.kind), properties.stage = 'used' AND toString(properties.repeated) = 'true'), x), 1, 0)),
      groupUniqArrayIf(toString(properties.kind), properties.stage = 'used'))) AS k
  FROM events WHERE event = 'tool_document' AND {filters} GROUP BY d) WHERE own > 0)
GROUP BY kind ORDER BY used_once + repeated_on_pages DESC
```

**Desktop or phone people, and which system**, a pie of browsers over 30 days. Each label carries the device's share of everyone, then the system's
share within it. "Unknown" is a person last seen before `os` was sent (PR 118, December 28, 2026). Someone who uses both devices counts on each side: a phone and a
computer cannot be linked, so a person who starts on one and finishes on the other reads as an unfinished phone document and a new desktop one.

```sql
SELECT concat(device, ': ', system) AS system_name, people, concat(device, ' ', toString(toInt(round(100 * in_device / everyone))), '% (', toString(in_device), '): ',
  system, ' ', toString(toInt(round(100 * people / in_device))), '% (', toString(people), ')') AS label
FROM (SELECT device, system, people, sum(people) OVER (PARTITION BY device) AS in_device, sum(people) OVER () AS everyone
  FROM (SELECT concat(upper(substring(kind, 1, 1)), substring(kind, 2, 20)) AS device, transform(os, ['windows', 'mac', 'linux', 'android', 'ios', 'other', ''],
      ['Windows', 'Mac', 'Linux', 'Android', 'iPhone', 'Other', 'Unknown'], os) AS system, count() AS people
    FROM (SELECT distinct_id, toString(properties.device) AS kind, max(ifNull(toString(properties.os), '')) AS os FROM events
      WHERE event = 'tool_browser' AND properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent') AND {filters} GROUP BY distinct_id, kind)
    GROUP BY device, system))
ORDER BY in_device DESC, device, system = 'Unknown', people DESC LIMIT 20
```

**What had people done when they left without a file** (insight aRcDTqfX), from the last `tool_left` of each first visit (`visit` `new`) that chose its own file and got none.
"Quick look" is `stay` up to 30 seconds and wins over what was marked; "Undid everything" is `reached` `marked` with `marks` `0`. Its SQL is in the insight.

**Finished or abandoned**, people over 28 days. Finished is any own document finished; abandoned is none, and nothing for an hour.
This and the next two replaced "On phones: who finished, and how much did the others do first" (saved, off the dashboard).

```sql
SELECT concat(name, ': ', toString(toInt(round(100 * finished / nullIf(finished + abandoned, 0)))), '% finished') AS device_label, finished, abandoned, still_working
FROM (SELECT if(device = 'phone', 'Phone', 'Desktop') AS name, countIf(done > 0) AS finished, countIf(done = 0 AND last <= now() - toIntervalHour(1)) AS abandoned,
    countIf(done = 0 AND last > now() - toIntervalHour(1)) AS still_working
  FROM (SELECT b.person AS person, any(b.device) AS device, sum(d.done) AS done, max(d.last) AS last
    FROM (SELECT distinct_id AS person, toString(properties.document) AS doc, any(toString(properties.device)) AS device FROM events WHERE event = 'tool_browser' AND {filters} GROUP BY person, doc
      HAVING countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) > 0) AS b
    JOIN (SELECT distinct_id AS doc, countIf(properties.stage = 'finished') AS done, max(timestamp) AS last FROM events WHERE event = 'tool_document' AND {filters} GROUP BY distinct_id) AS d ON b.doc = d.doc
    GROUP BY person) GROUP BY name) ORDER BY name
```

**How many elements did they place**, visits, not people: `tool_document` sends `marks` only on a `left` before a copy, so the number is missing for most who finished.
`tool_left` has it for both, per page load, and counts every repeated copy. A visit with no `tool_left` counts as "Some, number unknown" if it had a `tool_first_edit` or a file, else as "None".

```sql
SELECT tupleElement(row, 2) AS elements, tupleElement(row, 3) AS finished, tupleElement(row, 4) AS abandoned FROM (SELECT arrayJoin([
  tuple(1, 'None', countIf(size = 'none' AND done), countIf(size = 'none' AND NOT done)), tuple(2, 'Placed, then removed', countIf(size = 'removed' AND done), countIf(size = 'removed' AND NOT done)),
  tuple(3, '1', countIf(size = '1' AND done), countIf(size = '1' AND NOT done)), tuple(4, '2 to 5', countIf(size = '2_5' AND done), countIf(size = '2_5' AND NOT done)),
  tuple(5, '6 to 20', countIf(size = '6_20' AND done), countIf(size = '6_20' AND NOT done)), tuple(6, 'Over 20', countIf(size = 'over_20' AND done), countIf(size = 'over_20' AND NOT done)),
  tuple(7, 'Some, number unknown', countIf(size = 'unknown' AND done), countIf(size = 'unknown' AND NOT done))]) AS row
FROM (SELECT distinct_id, countIf(event = 'tool_result_ready') > 0 OR countIf(event = 'tool_left' AND properties.reached = 'saved') > 0 AS done, max(timestamp) AS last,
    countIf(event = 'tool_first_edit') AS edits, countIf(event = 'tool_left') AS lefts,
    argMaxIf(toString(properties.marks), timestamp, event = 'tool_left') AS marks, argMaxIf(toString(properties.reached), timestamp, event = 'tool_left') AS reached,
    multiIf(lefts > 0 AND marks != '0', marks, lefts > 0 AND (reached IN ('marked', 'asked', 'pressed', 'saved') OR edits > 0), 'removed', lefts > 0, 'none', edits > 0 OR done, 'unknown', 'none') AS size
  FROM events WHERE properties.tool = 'redact' AND event IN ('tool_file_accepted', 'tool_first_edit', 'tool_result_ready', 'tool_left')
    AND timestamp >= toDateTime('2026-12-27 12:00:00', 'UTC') AND {filters} GROUP BY distinct_id
  HAVING countIf(event = 'tool_file_accepted' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) > 0)
WHERE done OR last <= now() - toIntervalHour(1)) ORDER BY tupleElement(row, 1)
```

**Which types of elements did they use**, people over 28 days, one person in several bars.

```sql
SELECT tupleElement(row, 2) AS element, tupleElement(row, 3) AS finished, tupleElement(row, 4) AS abandoned FROM (SELECT arrayJoin(arrayMap((k, i) -> tuple(i,
    transform(k, ['blur', 'whiteout', 'blackout', 'delete', 'none'], ['Blur', 'Whiteout', 'Blackout', 'Delete', 'None placed'], k),
    arrayCount(p -> tupleElement(p, 1) AND has(tupleElement(p, 2), k), people), arrayCount(p -> NOT tupleElement(p, 1) AND has(tupleElement(p, 2), k), people)),
  ['blur', 'whiteout', 'blackout', 'delete', 'none'], [1, 2, 3, 4, 5])) AS row
FROM (SELECT groupArray(tuple(done > 0, if(length(kinds) = 0, ['none'], kinds))) AS people
  FROM (SELECT b.person AS person, sum(d.done) AS done, max(d.last) AS last, arrayDistinct(arrayFlatten(groupArray(d.kinds))) AS kinds
    FROM (SELECT distinct_id AS person, toString(properties.document) AS doc FROM events WHERE event = 'tool_browser' AND {filters} GROUP BY person, doc
      HAVING countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) > 0) AS b
    JOIN (SELECT distinct_id AS doc, countIf(properties.stage = 'finished') AS done, max(timestamp) AS last, groupUniqArrayIf(toString(properties.kind), properties.stage = 'used') AS kinds
      FROM events WHERE event = 'tool_document' AND {filters} GROUP BY distinct_id) AS d ON b.doc = d.doc
    GROUP BY person) WHERE done > 0 OR last <= now() - toIntervalHour(1))) ORDER BY tupleElement(row, 1)
```

**How many documents does each person open in a week, and in a month**, different own documents per browser over 30 days, and the last 7 of them.

```sql
SELECT tupleElement(row, 2) AS documents, tupleElement(row, 3) AS last_7_days, tupleElement(row, 4) AS last_30_days FROM (SELECT arrayJoin([
  tuple(1, '1', countIf(w = 1), countIf(n = 1)), tuple(2, '2', countIf(w = 2), countIf(n = 2)), tuple(3, '3 to 5', countIf(w BETWEEN 3 AND 5), countIf(n BETWEEN 3 AND 5)),
  tuple(4, '6 to 9', countIf(w BETWEEN 6 AND 9), countIf(n BETWEEN 6 AND 9)), tuple(5, '10 to 15', countIf(w BETWEEN 10 AND 15), countIf(n BETWEEN 10 AND 15)),
  tuple(6, '16 to 50', countIf(w BETWEEN 16 AND 50), countIf(n BETWEEN 16 AND 50)), tuple(7, '51 to 100', countIf(w BETWEEN 51 AND 100), countIf(n BETWEEN 51 AND 100)),
  tuple(8, '101 to 300', countIf(w BETWEEN 101 AND 300), countIf(n BETWEEN 101 AND 300)), tuple(9, 'Over 300', countIf(w > 300), countIf(n > 300))]) AS row
FROM (SELECT distinct_id, uniq(toString(properties.document)) AS n, uniqIf(toString(properties.document), timestamp >= now() - toIntervalDay(7)) AS w FROM events
  WHERE event = 'tool_browser' AND properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent') AND {filters} GROUP BY distinct_id))
ORDER BY tupleElement(row, 1)
```

**On how many days does a person use Redact in a month**, over 30 days. Coming back to saved work counts here; the practice letter does not.

```sql
SELECT tupleElement(row, 2) AS days_used, tupleElement(row, 3) AS people FROM (SELECT arrayJoin([
  tuple(1, '1 day', countIf(d = 1)), tuple(2, '2 days', countIf(d = 2)), tuple(3, '3 to 5 days', countIf(d BETWEEN 3 AND 5)),
  tuple(4, '6 to 10 days', countIf(d BETWEEN 6 AND 10)), tuple(5, '11 to 20 days', countIf(d BETWEEN 11 AND 20)), tuple(6, 'Over 20 days', countIf(d > 20))]) AS row
FROM (SELECT distinct_id, uniq(toDate(timestamp)) AS d FROM events
  WHERE event = 'tool_browser' AND properties.stage = 'opened' AND ifNull(properties.source, '') != 'practice' AND {filters} GROUP BY distinct_id))
ORDER BY tupleElement(row, 1)
```

**The 10 busiest people this month**, over 30 days. The code is the start of the browser's hash, only there to tell rows apart. Cleared site data or a second
computer splits one person in two, so a heavy user can look smaller than they are.

```sql
SELECT substring(person, 1, 6) AS person_code, device, documents, round(100 * documents / sum(documents) OVER ()) AS share_of_all, days_used
FROM (SELECT distinct_id AS person, any(toString(properties.device)) AS device, uniqIf(toString(properties.document), ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS documents,
    uniq(toDate(timestamp)) AS days_used
  FROM events WHERE event = 'tool_browser' AND properties.stage = 'opened' AND ifNull(properties.source, '') != 'practice' AND {filters} GROUP BY distinct_id)
WHERE documents > 0 ORDER BY documents DESC, days_used DESC, person LIMIT 10
```

**Which features do people use**, people over 28 days, one person in several bars. `way` came later than the rest, so box and brush start at PR 117.

```sql
SELECT feature, device, people FROM (SELECT feature, device, uniq(person) AS people, sum(uniq(person)) OVER (PARTITION BY feature) AS everyone
  FROM (SELECT b.person AS person, b.device AS device, arrayJoin(u.features) AS feature
    FROM (SELECT distinct_id AS person, toString(properties.document) AS doc, any(toString(properties.device)) AS device FROM events WHERE event = 'tool_browser' AND {filters} GROUP BY person, doc
      HAVING countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) > 0) AS b
    JOIN (SELECT distinct_id AS doc, arrayMap(x -> transform(x, ['blur', 'whiteout', 'blackout', 'delete', 'box', 'brush', 'repeated'],
          ['Blur', 'Whiteout', 'Blackout', 'Delete', 'Drawn as a box', 'Painted with the brush', 'Repeated on other pages'], x),
        arrayConcat(groupUniqArrayIf(toString(properties.kind), properties.stage = 'used'), groupUniqArrayIf(toString(properties.way), properties.stage = 'used' AND properties.way IS NOT NULL),
          if(countIf(properties.stage = 'used' AND toString(properties.repeated) = 'true') > 0, ['repeated'], []))) AS features
      FROM events WHERE event = 'tool_document' AND {filters} GROUP BY distinct_id) AS u ON b.doc = u.doc)
  GROUP BY feature, device)
ORDER BY everyone DESC, feature, device
```

## Why do they leave after hiding something?

The charts in this section count people from `tool_action` (since December 30, 2026, 16:23) and set those who left beside those who got a file:

- **Left:** hid at least one thing (`add`) in their own file, never a `get_file`, and nothing for an hour. They can still come back, and then move to the other group.
- **Got a file:** hid something before their first `get_file`. Only what came before that file counts.
- The practice letter is out by its `document` (ever opened with `source` `practice`), as only `open_file` carries `source`. People with only reopened marks are out.
- Sort by timestamp: `order` starts again on every page load.

Every chart starts with this, with its own facts per person in place of `<FACTS>`:

```sql
WITH acts AS (
  SELECT distinct_id AS person, timestamp AS t, toString(properties.action) AS a, toInt(properties.marks) AS m,
    toString(properties.kind) AS k, toString(properties.what) AS w, toString(properties.device) AS dev,
    minIf(timestamp, properties.action = 'get_file') OVER (PARTITION BY distinct_id) AS got,
    countIf(properties.action = 'get_file') OVER (PARTITION BY distinct_id) > 0 AS done,
    minIf(timestamp, properties.action IN ('pick_type', 'draw_nothing', 'add')) OVER (PARTITION BY distinct_id) AS tried
  FROM events
  WHERE {filters} AND event = 'tool_action' AND toString(properties.document) NOT IN (
    SELECT toString(properties.document) FROM events WHERE event = 'tool_action' AND properties.source = 'practice')),
people AS (
  SELECT person, any(dev) AS device, any(done) AS finished, <FACTS>
  FROM acts WHERE NOT done OR t < got GROUP BY person
  HAVING countIf(a = 'add') > 0 AND (any(done) OR max(t) < now() - INTERVAL 1 HOUR))
```

| Chart | Facts per person |
| --- | --- |
| Have enough people been counted yet? (`FGisKXpL`) | How many so far against how many are needed: 60 on a phone in each group, 70 on desktop with two or more types, 60 who took everything off |
| What was the last thing people did before they left? (`F6EZiRez`) | The last of `add`, `redo`, `undo`, `remove`, `change`, `pick_type`, `draw_nothing`, and for those who left also `press_download`. `undo` or `remove` with `marks` 0 is "Took everything off". Clearing the file is a step of its own (see below) |
| Did they struggle in the first minute? (`UR9XVonj`) | `draw_nothing`, `undo`, or `change` with `what` `resize`, less than a minute after `tried`; phone and desktop |
| Did they switch types or start over? (`AyxWAarL`) | More than one `kind` on `add` (`mixed` left out); any `undo` or `remove` with `marks` 0; phone and desktop |
| How soon did they stop? (`KWsLQbTZ`) | Seconds from the first event to the last one that isn't `open_file`, `hide_page` or `show_page` |
| Do people who left come back within two weeks? (`TQYhidCo`, in the closed section) | Its own query: how the first 6 hours ended (clearing the file after the last `add` is an ending of its own), and whether an `open_file` came between then and day 14. Only people first seen over 14 days ago, so empty until January 13, 2027 |

Checked December 31, 2026 against the raw list of actions of all 30 people (6 left, 24 got a file).

**Clearing a file** (live since December 31, 2026). Count it as `clear_file`, or `see_did_you_know` with `after` `clear`, whichever arrived: on computers most `clear_file`
were lost in the first day (1 of 14 arrived, iPhones 6 of 6), as the page reloads right after. That card has no `document`, so wrap it in `ifNull(..., '')` before the
practice letter's `NOT IN`, or the row drops out. People keep their id after clearing and files don't, so charts per person are unaffected, and in charts per file the
same file opened again is a new one.
