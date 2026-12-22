import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it } from 'vitest';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { indonesianRedactMessages } from '../lib/indonesian/messages.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';
import { RedactMessagesProvider } from '../state/redactMessagesContext.tsx';
import FindBar, { type FindSummary } from './FindBar.tsx';

const nothing: FindSummary = { open: 0, covered: 0, position: 0, total: 0, pages: 0, reading: null, failed: false, currentCovered: false, numPages: 1, pagesWithoutText: 0 };

const container = document.createElement('div');
document.body.appendChild(container);
afterEach(() => act(() => render(null, container)));

// The longest kind beside the menu button is what a phone has least room for; the button used to spill over Close.
it.each([
  ['English', englishRedactMessages, 390],
  ['English', englishRedactMessages, 320],
  ['Indonesian', indonesianRedactMessages, 390],
  ['Indonesian', indonesianRedactMessages, 320],
] as Array<[string, RedactMessages, number]>)('keeps every kind and the menu button inside the field, in %s (%#)', (_language, messages, width) => {
  container.style.width = `${width - 32}px`;
  for (const preset of ['email', 'phone', 'idNumber'] as const) {
    act(() => render(
      <RedactMessagesProvider messages={messages} editorMessages={englishSignMessages}>
        <FindBar
          term="" preset={preset} onTermChange={() => {}} onPresetChange={() => {}} summary={nothing}
          onPrev={() => {}} onNext={() => {}} redactStyle="blackout" onRedactStyleChange={() => {}}
          onRedactCurrent={() => {}} onRedactAll={() => {}} onClose={() => {}}
        />
      </RedactMessagesProvider>,
      container,
    ));
    const chip = container.querySelector('[data-redact-find-preset-chip]')!;
    const field = chip.parentElement!.getBoundingClientRect();
    const clear = chip.querySelector('button')!.getBoundingClientRect();
    const input = container.querySelector('[data-redact-find-input]')!.getBoundingClientRect();
    const trigger = container.querySelector('[data-redact-find-presets]')!;
    expect(trigger.getBoundingClientRect().right, preset).toBeLessThanOrEqual(field.right);
    expect(trigger.querySelector('svg')!.getBoundingClientRect().width, preset).toBeGreaterThan(10);
    expect(clear.right, preset).toBeLessThanOrEqual(input.left);
    expect(input.right, preset).toBeLessThanOrEqual(trigger.getBoundingClientRect().left);
  }
});
