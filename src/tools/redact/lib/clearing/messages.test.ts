import { expect, it } from 'vitest';
import { hebrewRedactMessages } from '../hebrew/messages.ts';
import { indonesianRedactMessages } from '../indonesian/messages.ts';
import { englishClearingMessages } from './messages.ts';

// Someone who took a file may have shared it, or put it on their own Drive: "never sent anywhere" would not be true for them.
it.each([
  ['English', englishClearingMessages, /anywhere/],
  ['Hebrew', hebrewRedactMessages.clearing, /לשום מקום/],
  ['Indonesian', indonesianRedactMessages.clearing, /ke mana pun/],
])('%s says "never sent anywhere" only to those who never took a file', (_language, { didYouKnow: { undone, clearedBody } }, anywhere) => {
  expect(undone.never.title).toMatch(anywhere);
  expect(clearedBody.never).toMatch(anywhere);
  expect(`${undone.succeeded.title} ${undone.succeeded.body} ${clearedBody.succeeded}`).not.toMatch(anywhere);
});
