# Redact data view (PDK-281)

What to read from `tool_document` and `tool_browser` ([maintenance-telemetry.md](./maintenance-telemetry.md)), one entry for
each chart of the [Redact dashboard](https://eu.posthog.com/project/346713/dashboard/1251915). A document is one `distinct_id` of
`tool_document`, a browser one of `tool_browser`. "Own file" is any `source` on `opened` but `practice`,
`restore` and `recent` (none at all is a file opened from the system's Open with), which leaves out the practice letter and work
already saved before this began. The per-visit numbers from before counted only `pick`, `drop` and `paste`. A week shows its full rate only after seven more days.

## PostHog's own reports

| Chart | Report |
| --- | --- |
| Main number: finished within 7 days | Funnel, historical trend by week, `tool_document` `opened` (own file) then `finished`, window 7 days |
| 1. Which step loses them | Funnel steps, `opened` (own file), `used`, `pressed`, `finished`, window 7 days, breakdown `device` |
| 4. Do people come back | Retention by week, first time, `tool_browser` `opened` (own file) to the same |

The first weeks of chart 4 take people who knew Redact before for new ones: filter `since` to `first` and `day` for only new ones.
It counts a return with the same file picked again; the exact count, with another document, needs `properties.document` in SQL.

## SQL

PostHog's time-to-convert bars are of equal width, and it has no report for the others. `{filters}` stands for the chart's own dates.

**2. How long finished documents took**, by the clock, from first opening to first finished file, over 90 days. No wait of 7 days and only finished
ones, so long times show up as days pass. `people` are browsers: one person with many documents counts once in each bar.

```sql
SELECT tupleElement(row, 1) AS time, tupleElement(row, 2) AS documents, tupleElement(row, 3) AS people FROM (SELECT arrayJoin([
  tuple('1 Under 1 min', countIf(secs <= 60), uniqIf(person, secs <= 60)),
  tuple('2 1 to 5 min', countIf(secs > 60 AND secs <= 300), uniqIf(person, secs > 60 AND secs <= 300)),
  tuple('3 5 to 30 min', countIf(secs > 300 AND secs <= 1800), uniqIf(person, secs > 300 AND secs <= 1800)),
  tuple('4 30 min to 3 hours', countIf(secs > 1800 AND secs <= 10800), uniqIf(person, secs > 1800 AND secs <= 10800)),
  tuple('5 3 to 24 hours', countIf(secs > 10800 AND secs <= 86400), uniqIf(person, secs > 10800 AND secs <= 86400)),
  tuple('6 1 to 3 days', countIf(secs > 86400 AND secs <= 259200), uniqIf(person, secs > 86400 AND secs <= 259200)),
  tuple('7 3 to 7 days', countIf(secs > 259200 AND secs <= 604800), uniqIf(person, secs > 259200 AND secs <= 604800)),
  tuple('8 Over 7 days', countIf(secs > 604800), uniqIf(person, secs > 604800))]) AS row
FROM (SELECT distinct_id AS person, toString(properties.document) AS doc, minIf(timestamp, properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS started,
    minIf(timestamp, properties.stage = 'finished') AS done, dateDiff('second', started, done) AS secs
  FROM events WHERE event = 'tool_browser' AND {filters} GROUP BY person, doc
  HAVING countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) > 0 AND countIf(properties.stage = 'finished') > 0)
WHERE secs >= 0) ORDER BY time
```

**2. Slow, or gave up**, by the clock. Documents opened over 7 days ago.

```sql
SELECT multiIf(isNull(done) OR secs > 604800, '7 Not finished in 7 days', secs <= 300, '1 Under 5 min', secs <= 1800, '2 5 to 30 min',
  secs <= 10800, '3 30 min to 3 hours', secs <= 86400, '4 3 to 24 hours', secs <= 259200, '5 1 to 3 days', '6 3 to 7 days') AS time, count() AS documents
FROM (SELECT started, done, dateDiff('second', started, done) AS secs FROM (
  SELECT distinct_id, minIf(timestamp, properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS started,
    if(countIf(properties.stage = 'finished') > 0, minIf(timestamp, properties.stage = 'finished'), NULL) AS done,
    countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS own
  FROM events WHERE event = 'tool_document' AND timestamp >= now() - INTERVAL 60 DAY GROUP BY distinct_id)
  WHERE own > 0 AND started < now() - INTERVAL 7 DAY)
GROUP BY time ORDER BY time
```

**2. Time on screen**, all visits of a finished document added up.

```sql
SELECT multiIf(seen <= 60, '1 Under 1 min', seen <= 300, '2 1 to 5 min', seen <= 900, '3 5 to 15 min', seen <= 3600, '4 15 to 60 min', '5 Over 1 hour') AS time, count() AS documents
FROM (SELECT distinct_id, sum(toFloat(properties.seen)) AS seen, countIf(properties.stage = 'finished') AS done
  FROM events WHERE event = 'tool_document' AND timestamp >= now() - INTERVAL 60 DAY GROUP BY distinct_id)
WHERE done > 0 GROUP BY time ORDER BY time
```

**3. Where unfinished ones stopped.** `marks` on the last `left` tells work taken back.

```sql
SELECT multiIf(pressed > 0, '4 Pressed Download, got no file', used > 0 AND marks = '0', '3 Marked, then took it all back', used > 0, '2 Marked, never pressed Download', '1 Never marked anything') AS stopped, count() AS documents
FROM (SELECT distinct_id, countIf(properties.stage = 'finished') AS done, countIf(properties.stage = 'pressed') AS pressed, countIf(properties.stage = 'used') AS used,
    argMaxIf(toString(properties.marks), timestamp, properties.stage = 'left') AS marks,
    countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) AS own, min(timestamp) AS started
  FROM events WHERE event = 'tool_document' AND timestamp >= now() - INTERVAL 60 DAY GROUP BY distinct_id)
WHERE done = 0 AND own > 0 AND started < now() - INTERVAL 7 DAY GROUP BY stopped ORDER BY stopped
```

**5. Does finishing the first one matter.** Share that opened another document in each of the 4 weeks after the first. Over 90 days.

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

**6. New and returning**, people a week by the month they first used Redact, over 180 days. An id lasts 90 days, so nobody shows as older than that.

```sql
SELECT week, formatDateTime(first_month, '%Y-%m') AS first_used, count() AS people
FROM (SELECT distinct_id, toStartOfMonth(min(timestamp)) AS first_month, arrayJoin(groupUniqArray(toDate(toStartOfWeek(timestamp)))) AS week
  FROM events WHERE event = 'tool_browser' AND properties.stage = 'opened' AND {filters} GROUP BY distinct_id)
GROUP BY week, first_used ORDER BY week, first_used
```

**7. Which way of hiding.** Documents that used each, and the share finished, once or repeated on other pages, over 28 days.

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

**Phone people or desktop people**, each browser once a week, over 180 days. Someone who uses both counts on each side: a phone and a computer
cannot be linked, so a person who starts on one and finishes on the other reads as an unfinished phone document and a new desktop one.

```sql
SELECT toDate(toStartOfWeek(timestamp)) AS week, toString(properties.device) AS device, uniq(distinct_id) AS people
FROM events WHERE event = 'tool_browser' AND properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent') AND {filters}
GROUP BY week, device ORDER BY week, device
```

**On phones: who finished, and how much did the others do first**, people over 28 days. Marks are the most a person had when leaving any document;
a mark repeated on other pages is one. "Unknown" is a person who marked and whose `left` never arrived ([maintenance-telemetry.md](./maintenance-telemetry.md)), never a zero.

```sql
SELECT multiIf(done > 0, '1 Finished', last > now() - toIntervalHour(1), '8 May still be working', length(kinds) = 0, '2 Left without marking', most = 0, '7 Marked, how much is unknown',
    most = 1, '3 Marked, then removed it', most = 2, '4 Left after 1 mark', most = 3, '5 Left after 2 to 5 marks', '6 Left after 6 or more marks') AS what_happened,
  multiIf(length(kinds) = 0, 'No element', length(kinds) = 1, 'One type of element', 'Several types') AS elements, count() AS people
FROM (SELECT b.person AS person, sum(d.done) AS done, max(d.last) AS last, max(d.most) AS most, arrayDistinct(arrayFlatten(groupArray(d.kinds))) AS kinds
  FROM (SELECT distinct_id AS person, toString(properties.document) AS doc FROM events WHERE event = 'tool_browser' AND properties.device = 'phone' AND {filters} GROUP BY person, doc
    HAVING countIf(properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent')) > 0) AS b
  JOIN (SELECT distinct_id AS doc, countIf(properties.stage = 'finished') AS done, max(timestamp) AS last, groupUniqArrayIf(toString(properties.kind), properties.stage = 'used') AS kinds,
      max(if(properties.stage = 'left', indexOf(['0', '1', '2_5', '6_20', 'over_20'], toString(properties.marks)), 0)) AS most
    FROM events WHERE event = 'tool_document' AND properties.device = 'phone' AND {filters} GROUP BY distinct_id) AS d ON b.doc = d.doc
  GROUP BY person)
GROUP BY what_happened, elements ORDER BY what_happened, elements
```

**How many documents does each person open**, different own documents per browser, over 90 days, as long as an id lasts.

```sql
SELECT tupleElement(row, 2) AS documents, tupleElement(row, 3) AS people FROM (SELECT arrayJoin([
  tuple(1, '1 document', countIf(n = 1)), tuple(2, '2 documents', countIf(n = 2)), tuple(3, '3 to 5', countIf(n BETWEEN 3 AND 5)),
  tuple(4, '6 to 9', countIf(n BETWEEN 6 AND 9)), tuple(5, '10 to 15', countIf(n BETWEEN 10 AND 15)), tuple(6, 'Over 15', countIf(n > 15))]) AS row
FROM (SELECT distinct_id, uniq(toString(properties.document)) AS n FROM events
  WHERE event = 'tool_browser' AND properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent') AND {filters} GROUP BY distinct_id))
ORDER BY tupleElement(row, 1)
```
