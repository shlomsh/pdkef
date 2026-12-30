// Prints the private feedback (PDK-299), newest first: npm run feedback:read [how many, 50 when left out]
import { pathToFileURL } from 'node:url';
import { parseEntries, readStore } from './ratings-read.mjs';

/**
 * One message: the day, tool and moment, the words, then the details that came with it.
 * @testSeam
 */
export const feedbackBlock = ({ day, kind, tool, moment, words, facts = {}, steps = [] }) => [
  `${day}  ${tool}  ${kind}  (${moment})`,
  // Anyone can write these: a control character could redraw the terminal, a new line could fake an entry.
  `  ${words?.replace(/[\p{Cc}\p{Cf}]+/gu, ' ') ?? '(no words)'}`,
  `  ${Object.entries(facts).map(([name, value]) => `${name}=${value}`).join(' ')}`,
  `  ${steps.join(', ')}`,
].join('\n');

async function main() {
  const count = Math.max(1, Math.floor(Number(process.argv[2])) || 50);
  const [reply] = await readStore([['LRANGE', 'feedback:entries', -count, -1]]);
  const entries = parseEntries(reply?.result).reverse();
  console.log(entries.length ? entries.map(feedbackBlock).join('\n\n') : '(no feedback yet)');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
