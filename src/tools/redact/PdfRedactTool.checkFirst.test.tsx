import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { resetRatingPromptForTests } from '#shell/RatingPrompt.tsx';
import { hebrewShellMessages, type ShellMessages } from '#shell/shellMessages.ts';
import { installBeaconRecorder } from '../../test/support/beaconRecorder.ts';
import PdfRedactTool from './PdfRedactTool.tsx';
import { installToolHarness, type ToolHarness } from '../../test/harness/toolHarness.ts';
import { buildPdf, openOriginal } from '../../test/support/redactCheckPdfs.test-helper.ts';
import { setInputFiles } from '../../test/support/setInputFiles.js';
import { resetTrailForTests } from './lib/documentTrail.ts';
import { waitUntil } from '../../test/support/waitUntil.ts';
import '../../test/support/realPdfjs.ts';

// PDK-179, PDK-186: the whole island, the real export and the real check. A Download with nothing left goes straight
// through; with places left it asks once, in one small note, and the answer is final. Words nobody could see ask the same way.

const query = <T extends Element = HTMLElement>(root: ParentNode, selector: string) => {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Expected ${selector}`);
  return found;
};
const settleUntil = (description: string, ready: () => boolean) => waitUntil(ready, { timeout: 8000 }).catch(() => { throw new Error(`Timed out waiting for ${description}`); });

describe('PdfRedactTool checks the copy before it downloads (PDK-179)', () => {
  let harness: ToolHarness;
  let container: HTMLElement;
  const downloads: string[] = [];
  const recordDownload = (event: Event) => {
    const link = (event.target as Element | null)?.closest?.('a[download]') as HTMLAnchorElement | null;
    if (link) downloads.push(link.href);
  };

  beforeEach(() => {
    harness = installToolHarness({ trackIndexedDb: true });
    downloads.length = 0;
    document.addEventListener('click', recordDownload, { capture: true });
  });
  afterEach(async () => {
    document.removeEventListener('click', recordDownload, { capture: true });
    act(() => render(null, container));
    container.remove();
    // A save still running would point the next test's saved work at a file its fresh store does not have (PDK-15).
    await harness.settle();
    harness.restore();
  });

  /** Opens a file whose first page has the same words on two lines, and gives its toolbar's buttons and that page. */
  async function openFile({ lines = ['Secret Alpha', 'Secret Alpha'], morePages = [], blankPages = 0, title, attachment, hidden, shellMessages }: { lines?: string[]; /** The lines of each page after the first. */ morePages?: string[][]; blankPages?: number; title?: string; attachment?: string; /** Words on a second page that no reader can see. */ hidden?: string; shellMessages?: ShellMessages } = {}) {
    const unseen = hidden ? [{ lines: [hidden], unseen: 'invisible' as const }] : [];
    const bytes = await buildPdf([{ lines }, ...unseen, ...morePages.map((words) => ({ lines: words })), ...Array.from({ length: blankPages }, () => ({}))], { title, attachment }) as Uint8Array<ArrayBuffer>;
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => { render(<PdfRedactTool shellMessages={shellMessages} />, container); });
    await waitUntil(() => query(container, 'input[type="file"]'));
    await act(async () => { setInputFiles(query<HTMLInputElement>(container, 'input[type="file"]'), [new File([bytes], 'letter.pdf', { type: 'application/pdf' })]); });
    await waitUntil(() => query(container, '.redact-draw-area'));
    const drawArea = query(container, '.redact-draw-area');
    // jsdom has no layout: give the page the box a browser would (the page is 400 x 200 pt).
    drawArea.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 1000, right: 500, bottom: 1000, x: 0, y: 0, toJSON() {} }) as DOMRect;
    const toolbarButton = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')).find((b) => b.textContent?.includes(label));
    const arm = (tool: string) => act(async () => { toolbarButton(tool)!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); });
    return { toolbarButton, arm, drawArea };
  }

  /** Opens the file, and draws one box on its first page, in the 500 x 1000 frame. */
  async function openAndBox(box: { from: [number, number]; to: [number, number] }, tool = 'Blackout', file: Parameters<typeof openFile>[0] = {}) {
    const { toolbarButton, arm, drawArea } = await openFile(file);
    await arm(tool);
    await act(async () => { drawArea.dispatchEvent(new MouseEvent('mousedown', { clientX: box.from[0], clientY: box.from[1], bubbles: true })); });
    await act(async () => { drawArea.dispatchEvent(new MouseEvent('mousemove', { clientX: box.to[0], clientY: box.to[1], bubbles: true })); });
    await act(async () => { window.dispatchEvent(new MouseEvent('mouseup')); });
    return toolbarButton;
  }

  /** Past the length whose words are read while covering, so only the check of the copy finds the other line. */
  const LONG = { blankPages: 50 };

  it('a clean copy downloads with no extra click, and nothing is held', async () => {
    const toolbarButton = await openAndBox({ from: [2, 2], to: [498, 998] });
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the download', () => downloads.length === 1);
    expect(container.querySelector('[data-redact-hold]')).toBeNull();
    expect(ask()).toBeNull();
  });

  it('asks for a rating after the download in the page\'s own language', async () => {
    resetRatingPromptForTests();
    setReportingEnabledForTests(true); // the ask only shows where a vote could be sent
    const beacons = installBeaconRecorder();
    try {
      const toolbarButton = await openAndBox({ from: [2, 2], to: [498, 998] }, 'Blackout', { shellMessages: hebrewShellMessages });
      await act(async () => { toolbarButton('Download')!.click(); });
      await settleUntil('the rating ask', () => container.querySelector('#rating-modal-title') !== null);
      expect(query(container, '#rating-modal-title').textContent).toBe('איך היינו?');
    } finally {
      beacons.restore();
      setReportingEnabledForTests(false);
      resetRatingPromptForTests();
    }
  });

  /** The note under the box, once the page's words are read: it tells about the other line. */
  const note = () => container.querySelector('[data-redact-places]');
  const noteThere = () => settleUntil('the note', () => note() !== null);
  /** The question a Download asks, and what it says. */
  const ask = () => container.querySelector('[data-redact-save-ask]');
  const asks = (text: string) => settleUntil(`"${text}"`, () => ask()?.textContent?.startsWith(text) ?? false);
  const answer = (which: 'help' | 'anyway' | 'close') => act(async () => { query(container, `[data-redact-ask="${which}"]`).click(); });
  const badge = () => container.querySelector('[data-export-badge]')?.textContent;

  // PDK-238: an attached file goes out with the copy and nothing reads inside it, so the person is told.
  it.each([
    ['says so', 'notes.txt', true],
    ['says nothing', undefined, false],
  ] as const)('after a download of a file with and without an attachment, it %s', async (_label, attachment, told) => {
    const toolbarButton = await openAndBox({ from: [2, 2], to: [498, 998] }, 'Blackout', { attachment });
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the download', () => downloads.length === 1);
    await settleUntil('the saved message', () => container.querySelector('[data-redact-done-result]') !== null);
    expect(container.textContent!.includes("This file has an attached file. I didn't look inside it.")).toBe(told);
  });

  // A press on a box or on its toolbar leaves the keyboard focus elsewhere, so the keys are read wherever it is.
  it.each([
    ['Backspace', 'the page', () => document.body],
    ['Delete', 'the page', () => document.body],
    ['Backspace', 'a toolbar button', () => container.querySelector<HTMLElement>('[role="toolbar"] button')!],
  ] as const)('%s removes the selected box with the focus on %s', async (key, _where, focused) => {
    await openAndBox({ from: [10, 120], to: [300, 300] }, 'Whiteout');
    const boxes = () => container.querySelectorAll('[data-redact-box-id]');
    const box = boxes()[0] as HTMLElement;
    await act(async () => { box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); window.dispatchEvent(new MouseEvent('mouseup')); });
    expect(box.hasAttribute('data-selected')).toBe(true);
    await act(async () => { focused().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
    expect(boxes()).toHaveLength(0);
  });

  it('leaves the selected box alone while a name is being typed', async () => {
    await openAndBox({ from: [10, 120], to: [300, 300] }, 'Whiteout');
    const boxes = () => container.querySelectorAll('[data-redact-box-id]');
    await act(async () => { boxes()[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); window.dispatchEvent(new MouseEvent('mouseup')); });
    const name = query(container, '[contenteditable="false"][aria-label][tabindex]');
    await act(async () => { name.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    await act(async () => { name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })); });
    expect(boxes()).toHaveLength(1);
  });

  // The question sits between the press and the save, and the name can be changed meanwhile.
  it('saves under a name typed while the question was open', async () => {
    const names: string[] = [];
    const keepName = (event: Event) => { const link = (event.target as Element | null)?.closest?.('a[download]'); if (link) names.push(link.getAttribute('download')!); };
    document.addEventListener('click', keepName, { capture: true });
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] });
    await noteThere();
    await act(async () => { toolbarButton('Download')!.click(); });
    expect(ask()).not.toBeNull();
    const name = query(container, '[contenteditable="false"][aria-label][tabindex]');
    await act(async () => { name.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
    await act(async () => { name.textContent = 'court-copy'; });
    await act(async () => { name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    await answer('anyway');
    await settleUntil('the download', () => names.length === 1);
    document.removeEventListener('click', keepName, { capture: true });
    expect(names).toEqual(['court-copy.pdf']);
  });

  it('asks once about the place left, shows it, and takes "Download anyway" as the answer (PDK-186)', async () => {
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] });
    await noteThere();
    expect(badge()).toBe('1 left');
    const download = () => act(async () => { toolbarButton('Download')!.click(); });

    await download();
    expect(ask()!.textContent).toBe('Still in 1 other placeShow meDownload anyway');
    expect(said()).toBe('Still in 1 other place.');
    expect(note()).toBeNull();
    await answer('help');
    expect(ask()).toBeNull();
    expect(note()!.textContent).toContain('2 of 2');
    expect(document.activeElement).toBe(query(container, '[data-places-action]'));

    await download();
    await answer('close');
    expect(ask()).toBeNull();
    expect(badge()).toBe('1 left');
    expect(downloads).toHaveLength(0);

    await download();
    await answer('anyway');
    await settleUntil('the download', () => downloads.length === 1);
    expect(badge()).toBeUndefined();
    await download();
    expect(ask()).toBeNull();
    await settleUntil('the second download', () => downloads.length === 2);
  });

  it('does not ask again about words it already asked about, also when they are on a page where nobody sees them', async () => {
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', { lines: ['Secret Alpha'], hidden: 'Secret Alpha' });
    await noteThere();
    await act(async () => { toolbarButton('Download')!.click(); });
    await asks('Still in 1 other place');
    await answer('anyway');
    await settleUntil('the download or a second question', () => downloads.length === 1 || ask() !== null);
    expect(ask()).toBeNull();
    expect(downloads).toHaveLength(1);
  });

  it('a skip is kept with the work, also when it is the last thing done (PDK-186)', async () => {
    await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', { lines: ['Secret Alpha', 'Secret Alpha', 'Secret Alpha'] });
    await noteThere();
    expect(query(container, '[data-export-badge]').textContent).toBe('2 left');
    /** Leaves the page, which saves what is new, and waits for the saved work to hold `extra`. */
    const savedWith = async (extra: object) => {
      await act(async () => { window.dispatchEvent(new Event('pagehide')); });
      let stored: unknown;
      await waitUntil(() => { void harness.storedDraft('redact').then((draft) => { stored = draft?.extra; }); expect(stored).toMatchObject(extra); });
    };
    await savedWith({});
    await act(async () => { query(container, '[data-places-action="show"]').click(); });
    await act(async () => { query(container, '[data-places-action="skip"]').click(); });
    expect(query(container, '[data-export-badge]').textContent).toBe('1 left');
    await savedWith({ skipped: ['0:13-25'] });
  });

  describe('and the file it saves, opened again', () => {
    /** Not in the same spot on every page, or the note would offer one repeat for all of them. */
    const NAMED = { lines: ['Secret Alpha', 'Room 1'], morePages: [['Room 2', 'Secret Alpha'], ['Room 3', '', 'Secret Alpha'], ['Secret Alpha', 'Room 4']] };
    const inNote = (action: 'show' | 'cover' | 'skip') => act(async () => { query(container, `[data-places-action="${action}"]`).click(); });
    /** At the second place: takes care of it, skips the third, and lets the fourth go with "Download anyway". */
    const oneMoreThenDownload = async (toolbarButton: (label: string) => HTMLButtonElement | undefined) => {
      await inNote('show');
      await inNote('cover');
      await inNote('skip');
      await act(async () => { toolbarButton('Download')!.click(); });
      expect(ask()!.textContent).toBe('Still in 1 other placeShow meDownload anyway');
      await answer('anyway');
      // The check of the copy stops it when something that was taken care of is still in it, with a question or a warning.
      const stopped = () => ask() ?? container.querySelector('[data-redact-hold]');
      await settleUntil('the download, or what stopped it', () => downloads.length === 1 || stopped() !== null);
      expect(stopped()?.textContent).toBeUndefined();
    };
    /** What a reader finds on each page of the copy that was downloaded. */
    const savedWords = async () => {
      const saved = await openOriginal(new Uint8Array(await harness.blobForUrl(downloads[0])!.arrayBuffer()), PDFJS_WASM_URL);
      try {
        return await Promise.all(Array.from({ length: saved.doc.numPages }, async (_, i) => (
          (await (await saved.doc.getPage(i + 1)).getTextContent()).items.flatMap((item) => ('str' in item && item.str.trim() ? [item.str] : []))
        )));
      } finally {
        await saved.close();
      }
    };

    it('has nothing of the pages that were covered, and still has the words that were skipped or let go', async () => {
      const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', NAMED);
      await noteThere();
      await oneMoreThenDownload(toolbarButton);
      expect(await savedWords()).toEqual([[], [], ['Room 3', 'Secret Alpha'], ['Secret Alpha', 'Room 4']]);
    });

    it('has lost only the words that were deleted, on the first page and through the note', async () => {
      const { toolbarButton, arm } = await openFile(NAMED);
      await arm('Delete');
      const piece = () => container.querySelector<HTMLElement>('[data-delete-id][title*="Secret Alpha"]');
      await settleUntil('what can be deleted', () => piece() !== null);
      await act(async () => { piece()!.click(); });
      await noteThere();
      await oneMoreThenDownload(toolbarButton);
      expect(await savedWords()).toEqual([['Room 1'], ['Room 2'], ['Room 3', 'Secret Alpha'], ['Secret Alpha', 'Room 4']]);
    });
  });

  it('asks the same after the check in a file too long to read beforehand, and covers in the person\'s own cover', async () => {
    // Covers the first line only (24 to 60 pt from the top); the second "Secret Alpha" (70 to 95 pt) stays in sight.
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Whiteout', LONG);
    const kinds = () => Array.from(container.querySelectorAll('[data-redact-box-id]'), (el) => el.getAttribute('aria-label'));
    const [drawn] = kinds();
    await act(async () => { toolbarButton('Download')!.click(); });
    await asks('Still on page 1');
    expect(ask()!.textContent).toBe('Still on page 1Cover it tooDownload anyway');
    expect(container.querySelector('[data-redact-hold]')).toBeNull();
    expect(downloads).toHaveLength(0);

    await answer('close');
    expect(ask()).toBeNull();
    await act(async () => { toolbarButton('Download')!.click(); });
    await asks('Still on page 1');
    await answer('help');
    await settleUntil('the covered copy', () => downloads.length === 1);
    expect(kinds()).toEqual([drawn, drawn]);
    expect(container.querySelector('[data-redact-done-strip]')).not.toBeNull();
    expect(ask()).toBeNull();
  });

  it('a word left partly showing beside the box is on the person\'s screen: it downloads with no question', async () => {
    // Over the start of "Secret" only.
    const toolbarButton = await openAndBox({ from: [10, 120], to: [60, 300] }, 'Blackout', { lines: ['Secret Alpha'] });
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the download', () => downloads.length === 1);
    expect(ask()).toBeNull();
    expect(said()).toBe('Saved. Download started.');
  });

  it('a covered word left in the file\'s title is taken out by itself: one download, no hold, and the message says so', async () => {
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', { lines: ['Secret Alpha'], title: 'Secret Alpha' });
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the download', () => downloads.length === 1);
    const line = "I also removed the file's title. It had the same words in it.";
    await settleUntil('the message', () => container.querySelector('[data-redact-done-strip] [data-redact-cleaned]') !== null);
    expect(inMessage('[data-redact-cleaned]').textContent).toBe(line);
    await settleUntil('the words, out loud', () => said()!.includes(line));
    expect(said()).toBe(`Saved. Download started. ${line}`);
    expect(container.querySelector('[data-redact-hold]')).toBeNull();
    expect(ask()).toBeNull();
    expect(downloads).toHaveLength(1);
  });

  it('says how much text the document has, once the words under the first box are read (PDK-281)', async () => {
    resetTrailForTests(); // the cap of a page load, which the tests before this one share
    setReportingEnabledForTests(true);
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', 'https://e.example.test');
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    const beacons = installBeaconRecorder();
    try {
      await openAndBox({ from: [10, 120], to: [300, 300] });
      await noteThere();
      const read = async () => ((await beacons.bodies()) as { event: string; properties: Record<string, unknown> }[]).filter(({ properties }) => properties?.stage === 'read');
      let next = beacons.next();
      let found = await read();
      while (found.length === 0) {
        await next;
        next = beacons.next();
        found = await read();
      }
      expect(found).toMatchObject([{ event: 'tool_document', properties: { words: 'few_words' } }]);
    } finally {
      beacons.restore();
      vi.unstubAllEnvs();
      setReportingEnabledForTests(false);
    }
  });

  describe('and asks how it went (PDK-186)', () => {
    let beacons: ReturnType<typeof installBeaconRecorder>;
    beforeEach(() => {
      resetRatingPromptForTests();
      setReportingEnabledForTests(true);
      beacons = installBeaconRecorder();
    });
    afterEach(() => {
      beacons.restore();
      setReportingEnabledForTests(false);
      resetRatingPromptForTests();
    });
    const cardAfter = (what: string) => settleUntil(`the card after ${what}`, () => container.querySelector('#rating-modal-title') !== null);

    it('in one card with the Saved line, after the question about a place left was answered', async () => {
      const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] });
      await noteThere();
      await act(async () => { toolbarButton('Download')!.click(); });
      await answer('anyway');
      await cardAfter('the download');
      expect(query(container, '[data-rating-lead]').textContent).toBe("Saved to your deviceLook it over before you share. I can't read words inside pictures.");
      expect(query(container, '#rating-modal-title').textContent).toBe('How did we do?');
    });

    it('also after "Download anyway" over words the check found', async () => {
      const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', { ...LONG, lines: ['Secret Alpha'], hidden: 'Secret Alpha' });
      await act(async () => { toolbarButton('Download')!.click(); });
      await asks('Still in the text of page 2');
      await answer('anyway');
      await cardAfter('the download');
      expect(downloads).toHaveLength(1);
    });
  });

  const said = () => query(container, '[aria-live="polite"]').textContent;
  const inMessage = (selector: string) => query(container, `[data-redact-done-strip] ${selector}`);
});
