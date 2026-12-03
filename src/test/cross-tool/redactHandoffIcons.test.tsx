// Subject: Redact's finish buttons (RedactDone.tsx) carry the icon their target tool has in src/data/tools.js.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { tools } from '../../data/tools.js';
import { DoneHandoffs } from '../../tools/redact/components/RedactDone.tsx';

/** The lucide class naming the icon a node draws, e.g. `lucide-file-input`. */
const iconName = (root: Element) => Array.from(root.querySelector('svg')?.classList ?? []).find((c) => c.startsWith('lucide-'));

describe('Redact\'s hand-off buttons wear their target tool\'s icon', () => {
  const container = document.createElement('div');
  afterEach(() => act(() => render(null, container)));

  function registryIcon(slug: string) {
    const Icon = tools.find((t) => t.slug === slug)!.icon;
    const holder = document.createElement('div');
    act(() => render(<Icon />, holder));
    return iconName(holder);
  }

  it.each([
    ['Make it a PDF', 'image-to-pdf', 'image/png'],
    ['Sign it', 'sign', null],
  ] as const)('%s draws %s\'s registry icon', (label, slug, picture) => {
    act(() => render(<DoneHandoffs fileSize={null} busy={false} failed={false} onHandoff={() => {}} picture={picture} />, container));
    const button = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(label))!;
    expect(iconName(button)).toBeDefined();
    expect(iconName(button)).toBe(registryIcon(slug));
  });
});
