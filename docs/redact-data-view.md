# Redact data view (PDK-281)

What to read from `tool_document` and `tool_browser` ([maintenance-telemetry.md](./maintenance-telemetry.md)), one entry for
each chart agreed for the Redact dashboard. Not created in PostHog yet. A document is one `distinct_id` of
`tool_document`, a browser one of `tool_browser`. "Own file" is any `source` on `opened` but `practice`,
`restore` and `recent` (none at all is a file opened from the system's Open with), which leaves out the practice letter and work
already saved before this began. The per-visit numbers from before counted only `pick`, `drop` and `paste`. A week shows its full rate only after seven more days.

## PostHog's own reports

| Chart | Report |
| --- | --- |
| Main number: finished within 7 days | Funnel, historical trend by week, `tool_document` `opened` (own file) then `finished`, window 7 days |
| 1. Which step loses them | Funnel steps, `opened` (own file), `used`, `pressed`, `finished`, window 7 days, breakdown `device` |
| 4. Do people come back | Retention by week, first time, `tool_browser` `opened` (own file) to the same |
| 7. Which way of hiding | Four funnels, `used` with that `kind` then `finished`, window 7 days; again with `repeated` `true` |

The first weeks of chart 4 take people who knew Redact before for new ones: filter `since` to `first` and `day` for only new ones.
It counts a return with the same file picked again; the exact count, with another document, needs `properties.document` in SQL.

## SQL

PostHog's time-to-convert bars are of equal width, and it has no report for the others.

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

**5. Does finishing the first one matter.** Came back with another document in the 4 weeks after the first.

```sql
SELECT if(finished > 0, 'Finished their first', 'Did not finish it') AS first_document, count() AS people, round(100 * countIf(others > 0) / count()) AS came_back_percent
FROM (SELECT e.distinct_id AS person, countIf(e.properties.stage = 'finished' AND e.properties.document = f.doc AND e.timestamp <= f.started + INTERVAL 7 DAY) AS finished,
    countIf(e.properties.stage = 'opened' AND ifNull(e.properties.source, '') NOT IN ('practice', 'restore', 'recent') AND e.properties.document != f.doc AND e.timestamp > f.started + INTERVAL 1 DAY AND e.timestamp <= f.started + INTERVAL 28 DAY) AS others
  FROM events AS e JOIN (SELECT distinct_id, argMin(toString(properties.document), timestamp) AS doc, min(timestamp) AS started
    FROM events WHERE event = 'tool_browser' AND properties.stage = 'opened' AND ifNull(properties.source, '') NOT IN ('practice', 'restore', 'recent') AND timestamp >= now() - INTERVAL 85 DAY GROUP BY distinct_id) AS f ON e.distinct_id = f.distinct_id
  WHERE e.event = 'tool_browser' AND e.timestamp >= now() - INTERVAL 85 DAY AND f.started < now() - INTERVAL 28 DAY GROUP BY person)
GROUP BY first_document
```

**6. New and returning**, people a week by the month they first used Redact. An id lasts 90 days, so nobody shows as older than that.

```sql
SELECT toStartOfWeek(e.timestamp) AS week, toStartOfMonth(f.started) AS first_used, uniq(e.distinct_id) AS people
FROM events AS e JOIN (SELECT distinct_id, min(timestamp) AS started FROM events WHERE event = 'tool_browser' AND timestamp >= now() - INTERVAL 180 DAY GROUP BY distinct_id) AS f ON e.distinct_id = f.distinct_id
WHERE e.event = 'tool_browser' AND e.properties.stage = 'opened' AND e.timestamp >= now() - INTERVAL 90 DAY
GROUP BY week, first_used ORDER BY week, first_used
```
