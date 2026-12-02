// Shlomi approves which comments become public notes (SEO-57): npm run ratings:approve
//   npm run ratings:approve                          list candidates and approved notes
//   npm run ratings:approve -- <n> "Nakuru, Kenya"   approve candidate n, with a place written by hand
//   npm run ratings:approve -- --remove a<number>    take an approved note down
//   npm run ratings:approve -- --decline <n>         never show candidate n and any comment with the same text: only stars stay (votes still count)
//   npm run ratings:approve -- --undecline d<number> put a declined comment back among the candidates
import { pathToFileURL } from 'node:url';
import { TOOL_IDS } from '../src/lib/app/toolIds.ts';
import { envFromFile, parseEntries } from './ratings-read.mjs';

/** Mirrors NOTES_KEY in src/site-lib/pinnedNote.ts (a script cannot import TS; a test keeps them equal). */
export const NOTES_KEY = 'rating:notes';
/** Comments Shlomi chose not to show. Only this script reads it; the site never does, and the votes are untouched. */
export const DECLINED_KEY = 'rating:declined';
const MAX_PLACE_LENGTH = 60;
/** Mirrors MAX_COMMENT_LENGTH in src/lib/telemetry/ratingSchema.ts, kept equal by the same test. */
export const MAX_COMMENT_LENGTH = 500;

/** Comments a person agreed to show and that are not yet notes, oldest first as the store keeps them, numbered from 1. */
export function candidates(entries, notes, declined = []) {
  const taken = new Set([...notes, ...declined].map((n) => n?.comment));
  return entries
    .filter((e) => e.share === true && typeof e.comment === 'string' && e.comment !== '')
    .map((e, i) => ({ ...e, n: i + 1 }))
    .filter((e) => !taken.has(e.comment));
}

/** Approved notes with their position in the raw list, so a number never shifts when another string is unreadable. */
export function approvedRows(noteStrings) {
  const rows = [];
  noteStrings.forEach((raw, i) => {
    const [note] = parseEntries([raw]);
    if (note) rows.push({ id: `a${i + 1}`, raw, note });
  });
  return rows;
}

/** What is stored for a declined comment: the text to match on and the vote facts to list, no place. */
export function declineRecord(entry) {
  const { comment, tool, stars, day, country } = entry;
  return JSON.stringify({ comment, tool, stars, day, country });
}

/** Declined comments with their position in the raw list, like approvedRows, so a number never shifts. */
export function declinedRows(strings) {
  const rows = [];
  strings.forEach((raw, i) => {
    const [record] = parseEntries([raw]);
    if (record && typeof record === 'object') rows.push({ id: `d${i + 1}`, raw, record });
  });
  return rows;
}

/** One line of the declined listing: the vote facts only, never the comment. */
export function declinedLine(row) {
  const r = row.record;
  return [row.id, r.day, r.tool, `${r.stars}★`, r.country ?? 'unknown'].join('  ');
}

/** The note exactly as it is stored and served. Refuses what parseNote would drop, so an approval never vanishes quietly. */
export function noteFrom(entry, place) {
  const p = String(place ?? '').trim();
  if (p === '') throw new Error('A place is needed, like "Nakuru, Kenya".');
  if ([...p].length > MAX_PLACE_LENGTH) throw new Error(`The place is over ${MAX_PLACE_LENGTH} characters.`);
  if (!TOOL_IDS.includes(entry.tool)) throw new Error(`Unknown tool "${entry.tool}".`);
  if (![1, 2, 3, 4, 5].includes(entry.stars)) throw new Error(`Stars must be 1 to 5, not ${entry.stars}.`);
  const words = typeof entry.comment === 'string' ? entry.comment : '';
  if (words.trim() === '' || [...words].length > MAX_COMMENT_LENGTH) throw new Error('The comment is empty or too long.');
  const country = /^[A-Z]{2}$/.test(entry.country ?? '') ? { country: entry.country } : {};
  const day = /^\d{4}-\d{2}-\d{2}$/.test(entry.day ?? '') ? { day: entry.day } : {};
  return { tool: entry.tool, stars: entry.stars, comment: words, place: p, ...country, ...day };
}

const USAGE = 'Usage:\n  npm run ratings:approve\n  npm run ratings:approve -- <n> "Nakuru, Kenya"\n  npm run ratings:approve -- --remove a<number>\n  npm run ratings:approve -- --decline <n>\n  npm run ratings:approve -- --undecline d<number>';
const where = (e) => (e.country ? `${e.country}${e.region ? `-${e.region}` : ''}` : 'unknown');

async function main() {
  const args = process.argv.slice(2);
  const remove = args[0] === '--remove' && /^a[1-9]\d*$/.test(args[1] ?? '') && args.length === 2;
  const decline = args[0] === '--decline' && /^[1-9]\d*$/.test(args[1] ?? '') && args.length === 2;
  const undecline = args[0] === '--undecline' && /^d[1-9]\d*$/.test(args[1] ?? '') && args.length === 2;
  const approve = /^[1-9]\d*$/.test(args[0] ?? '') && args.length === 2;
  if (args.length > 0 && !remove && !approve && !decline && !undecline) {
    console.error(USAGE);
    process.exit(1);
  }
  const env = { ...envFromFile(), ...process.env };
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    console.error('Missing KV_REST_API_URL/KV_REST_API_TOKEN: run `vercel env pull .env.local` first.');
    process.exit(1);
  }
  const pipeline = async (commands) => {
    const res = await fetch(`${url.replace(/\/+$/, '')}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
    });
    if (!res.ok) {
      console.error(`Store answered ${res.status}`);
      process.exit(1);
    }
    return res.json();
  };
  const [entriesReply, notesReply, declinedReply] = await pipeline([['LRANGE', 'rating:entries', 0, -1], ['LRANGE', NOTES_KEY, 0, -1], ['LRANGE', DECLINED_KEY, 0, -1]]);
  const noteStrings = notesReply?.result ?? [];
  const notes = parseEntries(noteStrings);
  const declinedStrings = declinedReply?.result ?? [];
  const declined = parseEntries(declinedStrings).filter((d) => d && typeof d === 'object');

  if (undecline) {
    const target = declinedRows(declinedStrings).find((r) => r.id === args[1])?.raw;
    if (target === undefined) {
      console.error(`No declined comment ${args[1]}.`);
      process.exit(1);
    }
    await pipeline([['LREM', DECLINED_KEY, 1, target]]);
    console.log(`Put ${args[1]} back among the candidates.`);
    return;
  }

  if (remove) {
    const target = approvedRows(noteStrings).find((r) => r.id === args[1])?.raw;
    if (target === undefined) {
      console.error(`No approved note ${args[1]}.`);
      process.exit(1);
    }
    await pipeline([['LREM', NOTES_KEY, 1, target]]);
    console.log(`Removed ${args[1]}. It leaves the site on the next deploy.`);
    return;
  }

  const list = candidates(parseEntries(entriesReply?.result), notes, declined);
  if (approve) {
    const entry = list.find((c) => c.n === Number(args[0]));
    if (!entry) {
      console.error(`No candidate ${args[0]}.`);
      process.exit(1);
    }
    let note;
    try {
      note = noteFrom(entry, args[1]);
    } catch (err) {
      console.error(err.message);
      process.exit(1);
    }
    await pipeline([['RPUSH', NOTES_KEY, JSON.stringify(note)]]);
    console.log(`Approved ${args[0]}. It shows on the next deploy.`);
    return;
  }

  if (decline) {
    const entry = list.find((c) => c.n === Number(args[1]));
    if (!entry) {
      console.error(`No candidate ${args[1]}.`);
      process.exit(1);
    }
    await pipeline([['RPUSH', DECLINED_KEY, declineRecord(entry)]]);
    console.log(`Declined ${args[1]}. The comment is never shown; its ${entry.stars}★ vote still counts.`);
    return;
  }

  console.log('Candidates');
  for (const c of list) console.log([c.n, c.day, c.tool, `${c.stars}★`, where(c), c.comment].join('  '));
  if (list.length === 0) console.log('(none waiting)');
  console.log('\nApproved');
  const rows = approvedRows(noteStrings);
  for (const r of rows) console.log([r.id, r.note.place, r.note.comment].join('  '));
  if (rows.length === 0) console.log('(none yet)');
  const declinedList = declinedRows(declinedStrings);
  if (declinedList.length > 0) {
    console.log('\nDeclined (stars only)');
    for (const r of declinedList) console.log(declinedLine(r));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
