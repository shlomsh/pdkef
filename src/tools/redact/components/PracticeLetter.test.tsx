import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileArrivalOf, resetFileArrivalForTests, takeArrival } from '#lib/handoff/fileArrival.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { installToolHarness, type ToolHarness } from '../../../test/harness/toolHarness.ts';
import PracticeLetter from './PracticeLetter.tsx';

const letter = {
  fileName: 'practice letter.pdf', href: '/images/letter.pdf', preview: '/images/letter.svg',
  alt: 'Practice letter.', action: 'Try it on this letter', failed: 'It did not load.',
};

describe('PracticeLetter', () => {
  let container: HTMLElement;
  let harness: ToolHarness;
  let opened: File[][];
  let answer: PromiseWithResolvers<Response>;
  let asked: string[];

  beforeEach(() => {
    harness = installToolHarness();
    resetFileArrivalForTests();
    opened = [];
    asked = [];
    answer = Promise.withResolvers<Response>();
    vi.stubGlobal('fetch', (url: string) => { asked.push(url); return answer.promise; });
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<PracticeLetter letter={letter} onOpen={(files) => opened.push(files)} />, container));
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    vi.unstubAllGlobals();
    harness.restore();
  });

  const button = () => container.querySelector('button')!;
  const press = () => act(() => { button().click(); });
  const settle = (result: Response) => act(async () => { answer.resolve(result); await drainPromises(); });

  it('asks for the letter only on a press, once, and hands it on as the practice letter', async () => {
    expect(asked).toEqual([]);
    press();
    press();
    expect(asked).toEqual([letter.href]);
    await settle(new Response('%PDF-1.7'));
    expect(opened).toHaveLength(1);
    const [file] = opened[0]!;
    expect([file!.name, file!.type]).toEqual([letter.fileName, 'application/pdf']);
    expect(fileArrivalOf(file!)?.by).toBe('practice');
    expect(takeArrival()).toEqual({ source: 'practice' });
  });

  it('says what the picture is and what a press does, in one name', () => {
    expect(button().textContent).toContain(letter.action);
    expect([...button().querySelectorAll('img')].map((img) => img.alt).filter(Boolean)).toEqual([letter.alt]);
  });

  it('says so, reports it and can be pressed again when the letter does not come', async () => {
    press();
    await settle(new Response('', { status: 503 }));
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(letter.failed);
    expect(opened).toEqual([]);
    await harness.flush();
    expect(harness.reports()).toEqual([expect.objectContaining({ step: 'load_sample' })]);

    answer = Promise.withResolvers<Response>();
    press();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await settle(new Response('%PDF-1.7'));
    expect(opened).toHaveLength(1);
  });

  it('drops the letter when the person opened a file of their own first', async () => {
    press();
    act(() => render(null, container));
    await settle(new Response('%PDF-1.7'));
    expect(opened).toEqual([]);
    expect(takeArrival()).toBeUndefined();
  });
});
