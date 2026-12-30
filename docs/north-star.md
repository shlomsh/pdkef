# North star: time to job done

Set by Shlomi, December 30, 2026, from reviews that praise PDkef for being simple and for being fast.
We read both as one thing, the time from start to job done. It is the main guideline
for product work and the number the analytics start from.

## What it means for a change

The time has two halves, and a change can help or hurt either one:

- **The person's own part**: how many steps, choices and words stand between them and the file. A clean,
  minimal, well-designed screen shortens it. This is the larger half in the tools where people mark or arrange.
- **The waiting**: opening the page and the file, every response to a tap, and the save. Cache, on-device
  work and preparing the result before it is asked for shorten it.

Ask of every change: does someone with a small, ordinary file finish sooner, later or the same? A new step,
question, dialog or option has to earn its place against that. So does work added between Download and the file.

- Small files and small edits must be quick.
- A heavy job (many files, pages or edits) on a slow device may take time, as long as we show that we are
  working and how far along it is, and can say when the device is low on resources.
- Never at the cost of an invariant in [CLAUDE.md](../CLAUDE.md): nothing leaves the device, nothing stays
  behind a Redact box, and fonts match the export.

How to design for it is in [ux-design-guidelines.md](./ux-design-guidelines.md), first of all "The simple case is the minimum".

## The measure

**Of the jobs people finish, half take this long or less, from choosing the file to the finished file.** One
number per tool, over 7 days. Never add the tools into one number: it would move whenever more people come for
Merge than for Redact.

It needs no new tracking. It is read from events we already send ([maintenance-telemetry.md](./maintenance-telemetry.md)):

- **Start**: the first `tool_file_accepted` of a page load in a tool, without `source` `practice`, `restore` or `recent`.
- **Done**: the first `tool_result_ready` after it. In tools that prepare the file ahead, such as Merge, it is sent
  when the person presses Download, not when the file is prepared. Unlock and Protect send it once the file is made,
  before Download, so their time ends a little earlier.
- Left out: test events, and Indonesia and Turkey, as in the Redact save charts ([redact-data-view.md](./redact-data-view.md)).

**Always read it with the share who finish.** A time that falls because slow people gave up is not better.

It lives at the top of the [PDkef report](https://eu.posthog.com/project/346713/dashboard/1109529): the time, the
share who finish, and a table of every tool with at least 20 chosen files.

What it does not see:

- The time before the file is accepted. The page view's `ready` and the file's `ms` cover that part, as bands.
- A second job in the same page load, and work finished on a later visit, which reads as not finished.
- Why it was long. Reading a contract before marking it is not a fault of ours, so compare a tool with its own past,
  not with another tool. When a release should change it, add an annotation to the chart and compare by `build`.

## Where it started

28 days to December 30, 2026. The last wait is from pressing Download to the file, for the job in the middle.

| Tool | Half are done within | 9 of 10 are done within | Finish | Of that, the save | Files chosen |
| --- | --- | --- | --- | --- | --- |
| Redact | 83 s | 377 s | 71% | 0.6 s | 1,857 |
| Merge | 15 s | 104 s | 88% | under 0.1 s | 465 |
| Compress | 14 s | 58 s | 59% | under 0.1 s | 139 |
| Sign | 137 s | 523 s | 39% | under 0.1 s | 119 |

The other tools had under 60 chosen files each, too few to steer by. In the usual Redact job the save is under 1%
of the time, so the steps on screen are where most of it can be won; slow saves still matter for the people who meet them.
