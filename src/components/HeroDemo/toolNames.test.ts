import { describe, expect, it } from 'vitest';
import { getHeroDemoMessages } from '../../i18n/heroDemoMessages';
import { englishRedactMessages, getRedactMessages } from '../../tools/redact/messages';
import { englishSignMessages, getSignMessages } from '../../tools/sign/messages';

// The demo's tool bars name their tools as the real ones do, in every language
// that has its own copy of the tool.
describe.each(['en', 'he', 'id'] as const)('demo tool names, %s', (locale) => {
  const demo = getHeroDemoMessages(locale);

  it('match Sign', () => {
    const sign = getSignMessages(locale);
    if (locale !== 'en') expect(sign).not.toBe(englishSignMessages);
    expect([demo.signToolChipText, demo.signToolChipDate, demo.signToolChipMark, demo.signToolChipWhiteout, demo.signToolChipSign])
      .toEqual([sign.textButton, sign.dateButton, sign.markButton, sign.whiteoutButton, sign.signButton]);
  });

  const redact = getRedactMessages(locale);
  it.skipIf(locale !== 'en' && redact === englishRedactMessages)('match Redact', () => {
    const { blur, blackout, whiteout, delete: remove } = redact.toolCopy;
    expect([demo.blurToolChipBlur, demo.blurToolChipBlackout, demo.blurToolChipWhiteout, demo.blurToolChipDelete])
      .toEqual([blur.button, blackout.button, whiteout.button, remove.button]);
  });
});
