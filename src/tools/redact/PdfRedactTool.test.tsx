import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import PdfRedactTool from './PdfRedactTool.tsx';
import { toolVideos } from '../../data/toolVideos.js';
import { resetFileArrivalForTests, takeArrival } from '#lib/handoff/fileArrival.ts';
import { HeldFile } from '../../test/support/heldFile.ts';
import { answerInTurn, answerNetwork } from '../../test/support/network.ts';
import { setInputFiles } from '../../test/support/setInputFiles.js';
import { waitUntil } from '../../test/support/waitUntil.ts';

const letter = {
  files: [{ fileName: 'letter.pdf', href: 'http://localhost:3000/letter.pdf', type: 'application/pdf' }], picture: '/letter.svg',
  alt: 'Practice letter.', action: 'Try it on this letter', failed: '',
  drop: 'Drop a PDF or picture here', dropNote: 'Anywhere on the page works.',
};

describe('PdfRedactTool before a file is opened', () => {
  answerNetwork();
  let container = document.createElement('div');

  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    container = document.createElement('div');
  });

  it('renders the initial file dropper zone', async () => {
    document.body.appendChild(container);
    act(() => render(<PdfRedactTool />, container));

    // BasePdfTool shows a holding dropzone with no file input until the on-device draft check settles;
    // wait for the input so the tool's mount effects are done before the test unmounts it.
    await waitUntil(() => container.querySelector('input[type="file"]') !== null);

    const dropzone = container.querySelector('[data-dropzone]');
    expect(dropzone).not.toBeNull();
    expect(dropzone?.textContent).toContain('Select or drop a PDF or picture to redact');
  });

  it("a file of the person's own, picked while the letter is on its way, is not replaced by it", async () => {
    document.body.appendChild(container);
    resetFileArrivalForTests();
    const answer = Promise.withResolvers<Response>();
    const asked = answerInTurn('get', letter.files[0]!.href, () => answer.promise);
    act(() => render(<PdfRedactTool practice={letter} />, container));
    await waitUntil(() => container.querySelector('input[type="file"]') !== null);
    const button = container.querySelector<HTMLElement>('[data-practice-open]')!;

    act(() => { button.click(); });
    await asked.arrived(1);
    const own = new HeldFile(new Uint8Array([1]), 'own.pdf');
    act(() => setInputFiles(container.querySelector<HTMLInputElement>('input[type="file"]')!, [own]));
    await own.started;
    takeArrival();
    answer.resolve(new Response('%PDF-1.7'));
    await waitUntil(() => button.getAttribute('aria-busy') === 'false');
    expect(takeArrival()).toBeUndefined();
  });

  it('with a practice letter, the sheet is its picture, the heading and the two ways in', async () => {
    document.body.appendChild(container);
    act(() => render(<PdfRedactTool practice={letter} video={toolVideos.redact} />, container));
    await waitUntil(() => container.querySelector('input[type="file"]') !== null);

    const sheet = container.querySelector('[data-empty-state]')!;
    const picture = sheet.querySelector('[data-letter-picture]')!;
    expect([...picture.querySelectorAll<HTMLImageElement>('img')].map((img) => img.alt).filter(Boolean)).toEqual([letter.alt]);
    expect(picture.querySelector('button')).toBeNull();
    expect(sheet.querySelector('[data-sheet-heading]')!.textContent).toContain(letter.drop);
    expect([...sheet.querySelector('[data-pick-row]')!.children].map((way) => way.textContent)).toEqual(['Choose file', letter.action]);
    expect(sheet.querySelector('[data-privacy-line]')).toBeNull();
    expect(sheet.querySelector('[data-video-offer]')).toBeNull();
    expect(sheet.lastElementChild!.hasAttribute('data-sheet-end')).toBe(true);
  });
});
