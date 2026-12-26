import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileArrivalOf, resetFileArrivalForTests, takeArrival } from '#lib/handoff/fileArrival.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { until } from '../../../test/support/until.js';
import { answerInTurn, answerNetwork } from '../../../test/support/network.ts';
import { installToolHarness, type ToolHarness } from '../../../test/harness/toolHarness.ts';
import PracticeLetter from './PracticeLetter.tsx';

const letter = {
  fileName: 'practice letter.pdf', href: 'http://localhost:3000/images/letter.pdf', preview: '/images/letter.svg',
  alt: 'Practice letter.', action: 'Try it on this letter', failed: 'It did not load.',
};

describe('PracticeLetter', () => {
  answerNetwork();
  let container: HTMLElement;
  let harness: ToolHarness;
  let opened: File[][];
  let arrived: PromiseWithResolvers<void>;
  let ownPicks: { current: number };
  let answers: PromiseWithResolvers<Response>[];
  let asked: ReturnType<typeof answerInTurn>;

  beforeEach(() => {
    harness = installToolHarness();
    resetFileArrivalForTests();
    opened = [];
    ownPicks = { current: 0 };
    arrived = Promise.withResolvers<void>();
    answers = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
    asked = answerInTurn('get', letter.href, ...answers.map((answer) => () => answer.promise));
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<PracticeLetter letter={letter} ownPicks={ownPicks} onOpen={(files) => { opened.push(files); arrived.resolve(); }} />, container));
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    harness.restore();
  });

  const button = () => container.querySelector('button')!;
  const alert = () => container.querySelector<HTMLElement>('[role="alert"]');
  const press = () => act(() => { button().click(); });
  const pdf = () => new Response('%PDF-1.7');

  it('asks for the letter only on a press, once, and hands it on as the practice letter', async () => {
    await drainPromises();
    expect(asked).toHaveLength(0);
    press();
    press();
    await act(async () => { answers[0]!.resolve(pdf()); await arrived.promise; });
    expect(asked).toHaveLength(1);
    expect(opened).toHaveLength(1);
    const [file] = opened[0]!;
    expect([file!.name, file!.type]).toEqual([letter.fileName, 'application/pdf']);
    expect(fileArrivalOf(file!)?.by).toBe('practice');
    expect(takeArrival()).toEqual({ source: 'practice' });
  });

  it('says what the picture is and what a press does, in one name', () => {
    expect(button().textContent).toContain(letter.action);
    expect([...button().querySelectorAll<HTMLImageElement>('img')].map((img) => img.alt).filter(Boolean)).toEqual([letter.alt]);
  });

  it('says so, reports it and can be pressed again when the letter does not come', async () => {
    press();
    answers[0]!.resolve(new Response('', { status: 503 }));
    await until(alert);
    expect(alert()!.textContent).toBe(letter.failed);
    expect(opened).toEqual([]);
    await harness.flush();
    expect(harness.reports()).toEqual([expect.objectContaining({ step: 'load_sample' })]);

    press();
    expect(alert()).toBeNull();
    await act(async () => { answers[1]!.resolve(pdf()); await arrived.promise; });
    expect(opened).toHaveLength(1);
  });

  it('drops the letter when the person picked a file of their own that is still being read, and can be pressed again', async () => {
    press();
    await asked.arrived(1);
    ownPicks.current += 1;
    answers[0]!.resolve(pdf());
    await until(() => button().getAttribute('aria-busy') === 'false');
    expect(opened).toEqual([]);
    expect(takeArrival()).toBeUndefined();
    press();
    await act(async () => { answers[1]!.resolve(pdf()); await arrived.promise; });
    expect(opened).toHaveLength(1);
  });

  it('drops the letter when the sheet is gone by the time it comes', async () => {
    press();
    await asked.arrived(1);
    act(() => render(null, container));
    answers.forEach((answer) => answer.resolve(pdf()));
    // A later request to the same place, read to its end: the dropped one has finished by then.
    await (await fetch(letter.href)).blob();
    await drainPromises();
    expect(opened).toEqual([]);
    expect(takeArrival()).toBeUndefined();
  });
});
