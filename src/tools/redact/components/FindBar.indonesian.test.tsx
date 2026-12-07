import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { indonesianRedactMessages } from '../lib/indonesian/messages.ts';
import { RedactMessagesProvider } from '../state/redactMessagesContext.tsx';
import FindBar, { type FindSummary } from './FindBar.tsx';

const summary: FindSummary = { open: 2, covered: 1, position: 1, total: 3, pages: 2, reading: { done: 2, of: 20 }, failed: false, currentCovered: false };

describe('FindBar in Indonesian (LOC-20)', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  afterEach(() => act(() => render(null, container)));

  const mount = (props: { preset: 'email' | null; summary: FindSummary }) => act(() => render(
    <RedactMessagesProvider messages={indonesianRedactMessages} editorMessages={englishSignMessages}>
      <FindBar
        term="jane" preset={props.preset} onTermChange={() => {}} onPresetChange={() => {}} summary={props.summary}
        onPrev={() => {}} onNext={() => {}} redactStyle="blackout" onRedactStyleChange={() => {}}
        onRedactCurrent={() => {}} onRedactAll={() => {}} onClose={() => {}}
      />
    </RedactMessagesProvider>,
    container,
  ));

  it('shows the preset chip in Indonesian', () => {
    mount({ preset: 'email', summary });
    expect(container.querySelector('[data-redact-find-preset-chip]')?.textContent).toContain('Alamat email');
  });

  it('reads the status in Indonesian', () => {
    mount({ preset: null, summary });
    const text = container.querySelector('[data-redact-find-status]')?.textContent ?? '';
    expect(text).not.toMatch(/Reading page| of | on 2 pages|covered/);
    expect(text).toContain('2 halaman');
  });

  it('says no matches in Indonesian', () => {
    mount({ preset: null, summary: { ...summary, total: 0, position: 0, reading: null } });
    expect(container.querySelector('[data-redact-find-status]')?.textContent).toBe('Tidak ada hasil');
  });
});
