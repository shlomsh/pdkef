import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { resetRatingPromptForTests } from '#shell/RatingPrompt.tsx';
import { hebrewShellMessages, type ShellMessages } from '#shell/shellMessages.ts';
import { installBeaconRecorder } from '../../test/support/beaconRecorder.ts';
import PdfRedactTool from './PdfRedactTool.tsx';
import { installToolHarness, type ToolHarness } from '../../test/harness/toolHarness.ts';
import { buildPdf } from '../../test/support/redactCheckPdfs.test-helper.ts';
import { setInputFiles } from '../../test/support/setInputFiles.js';
import { waitUntil } from '../../test/support/waitUntil.ts';
import '../../test/support/realPdfjs.ts';

// PDK-179: the whole island, the real export and the real check. The copy is checked before it downloads; a clean
// one downloads with no extra click, a repeat in plain sight is told about (PDK-204), and one nobody sees holds the copy.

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
    harness = installToolHarness();
    downloads.length = 0;
    document.addEventListener('click', recordDownload, { capture: true });
  });
  afterEach(() => {
    document.removeEventListener('click', recordDownload, { capture: true });
    act(() => render(null, container));
    container.remove();
    harness.restore();
  });

  /** Opens a one-page file with the same words on two lines, and draws one Blackout box in the 500 x 1000 frame. */
  async function openAndBox(box: { from: [number, number]; to: [number, number] }, tool = 'Blackout', { lines = ['Secret Alpha', 'Secret Alpha'], blankPages = 0, title, hidden, shellMessages }: { lines?: string[]; blankPages?: number; title?: string; /** Words on a second page that no reader can see. */ hidden?: string; shellMessages?: ShellMessages } = {}) {
    const unseen = hidden ? [{ lines: [hidden], unseen: 'invisible' as const }] : [];
    const bytes = await buildPdf([{ lines }, ...unseen, ...Array.from({ length: blankPages }, () => ({}))], { title }) as Uint8Array<ArrayBuffer>;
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
    await act(async () => { toolbarButton(tool)!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })); });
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
    expect(container.querySelector('[data-saved-file-check]')).not.toBeNull();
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

  it('says before saving what is left, and says it once: the Saved message does not repeat it (PDK-186)', async () => {
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] });
    await noteThere();
    expect(query(container, '[data-export-badge]').textContent).toBe('1 left');
    expect(query(container, '[data-redact-places-left]').textContent).toContain('1 other place has the same words');
    await act(async () => { query(container, '[data-places-close]').click(); });
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the download', () => downloads.length === 1);
    await settleUntil('the message', () => container.querySelector('[data-redact-done-strip]') !== null);
    expect(container.querySelector('[data-redact-hold]')).toBeNull();
    expect(container.querySelector('[data-redact-repeats]')).toBeNull();
    // Still in the check under the pages, and still a press away.
    expect(container.querySelector('[data-saved-file-check] [data-check-term="Secret Alpha"]')).not.toBeNull();
    await act(async () => { query(container, '[data-redact-places-left] button').click(); });
    expect(query(container, '[data-redact-places]').textContent).toContain('2 of 2');
  });

  it('a covered word in plain sight elsewhere downloads, and the Saved message offers to cover it too (PDK-204)', async () => {
    // Covers the first line only (24 to 60 pt from the top); the second "Secret Alpha" (70 to 95 pt) stays in sight.
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', LONG);
    expect(container.querySelectorAll('[data-redact-box-id]')).toHaveLength(1);
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the download', () => downloads.length === 1);
    expect(container.querySelector('[data-redact-hold]')).toBeNull();
    expect(query(container, '[data-redact-done-strip] [data-redact-repeats]').textContent).toContain('“Secret Alpha” is also on page 1.');
    expect(query(container, '[aria-live="polite"]').textContent).toContain('“Secret Alpha” is also on page 1.');

    await act(async () => { query(container, '[data-redact-repeats-hide]').click(); });
    await settleUntil('the covered copy', () => downloads.length === 2);
    // The new box is one step Undo takes back, and the Saved message is back with nothing more to tell.
    expect(container.querySelectorAll('[data-redact-box-id]')).toHaveLength(2);
    expect(container.querySelector('[data-redact-done-strip]')).not.toBeNull();
    expect(container.querySelector('[data-redact-repeats]')).toBeNull();
  });

  it('the Download under the pages tells about the repeat under the toolbar too, and the message can be closed', async () => {
    await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', LONG);
    const below = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((b) => b.textContent?.includes('Download') && !b.closest('[role="toolbar"]'));
    await act(async () => { below[0]!.click(); });
    await settleUntil('the message', () => container.querySelector('[data-redact-done-strip] [data-redact-repeats]') !== null);
    await act(async () => { query(container, '[data-redact-done-strip] button[aria-label="Close"]').click(); });
    expect(container.querySelector('[data-redact-done-strip]')).toBeNull();
  });

  it('"Add a box over it" in the saved-file check covers the one place it names, with nothing more downloaded', async () => {
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', LONG);
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the check', () => container.querySelector('[data-saved-file-check] [data-check-term="Secret Alpha"]') !== null);
    const term = query(container, '[data-saved-file-check] [data-check-term="Secret Alpha"]');
    expect(term.textContent).toContain('Page 1: still visible in the picture.');

    await act(async () => { Array.from(term.querySelectorAll('button')).find((b) => b.textContent === 'Add a box over it')!.click(); });
    expect(container.querySelectorAll('[data-redact-box-id]')).toHaveLength(2);
    expect(container.querySelector('[data-saved-file-check]')).toBeNull();
    expect(downloads).toHaveLength(1);
  });

  it('covers a repeat the way the person covered it: a Whiteout stays a Whiteout', async () => {
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Whiteout', LONG);
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the download', () => downloads.length === 1);
    const kinds = () => Array.from(container.querySelectorAll('[data-redact-box-id]'), (el) => el.getAttribute('aria-label'));
    const [drawn] = kinds();

    await act(async () => { query(container, '[data-redact-repeats-hide]').click(); });
    await settleUntil('the covered copy', () => downloads.length === 2);
    expect(kinds()).toEqual([drawn, drawn]);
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
    // The check of the copy that downloaded: the title is not in it, so nothing is listed.
    const check = query(container, '[data-saved-file-check]');
    expect(check.querySelector('[data-check-term] li')).toBeNull();
    expect(check.textContent).not.toContain('title');
    expect(downloads).toHaveLength(1);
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
    const asked = () => container.querySelector('#rating-modal-title') !== null;
    /** Longer than the question takes to open after a download. */
    const aWhile = () => act(() => new Promise<void>((resolve) => { setTimeout(resolve, 1900); }));

    it('without waiting, when the place left was already told about while covering', async () => {
      const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] });
      await noteThere();
      await act(async () => { toolbarButton('Download')!.click(); });
      await settleUntil('the rating ask', asked);
      expect(query(container, '#rating-modal-title').textContent).toBe('How did we do?');
    });

    it('only once the message about a word still in sight is closed', async () => {
      const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', LONG);
      await act(async () => { toolbarButton('Download')!.click(); });
      await settleUntil('the message', () => container.querySelector('[data-redact-done-strip] [data-redact-repeats]') !== null);
      await aWhile();
      expect(asked()).toBe(false);
      await act(async () => { query(container, '[data-redact-done-strip] button[aria-label="Close"]').click(); });
      await settleUntil('the rating ask', asked);
    });

    it('as before after "Download anyway", which was the answer already', async () => {
      const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', { hidden: 'Secret Alpha' });
      await act(async () => { toolbarButton('Download')!.click(); });
      await settleUntil('the hold', () => container.querySelector('[data-redact-hold]') !== null);
      await act(async () => { query(container, '[data-redact-hold-anyway]').click(); });
      await settleUntil('the rating ask', asked);
      expect(container.querySelector('[data-redact-done-strip]')).not.toBeNull();
    });
  });

  const said = () => query(container, '[aria-live="polite"]').textContent;
  /** A press outside `act`, which would hold every render back to its end: how renders and effects interleave with the save is the subject. */
  const press = (selector: string) => query(container, selector).click();
  const inMessage = (selector: string) => query(container, `[data-redact-done-strip] ${selector}`);

  it('a word left partly showing beside the box is one thing to look at, said once, and Show me goes to the check that lists it (PDK-185)', async () => {
    // Over the start of "Secret" only; no other "Secret" in the file, so there is no repeat to tell about.
    const toolbarButton = await openAndBox({ from: [10, 120], to: [60, 300] }, 'Blackout', { lines: ['Secret Alpha'] });
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the download', () => downloads.length === 1);
    expect(container.querySelector('[data-redact-hold]')).toBeNull();
    expect(container.querySelector('[data-redact-repeats]')).toBeNull();
    expect(inMessage('[data-redact-check-result]').textContent).toContain('1 thing to look at');
    expect(said()).toBe('Saved. Download started. 1 thing to look at');

    const check = query(container, '[data-saved-file-check]');
    expect(query(check, '[data-check-term="Secret"]').textContent).toContain('Page 1: still visible in the picture.');
    check.scrollIntoView = () => {};
    await act(async () => { inMessage('[data-redact-show-check]').click(); });
    expect(document.activeElement).toBe(check);
  });

  it('"Download anyway" says how many things the check lists, after the save is said (PDK-185)', async () => {
    const toolbarButton = await openAndBox({ from: [10, 120], to: [300, 300] }, 'Blackout', { lines: ['Secret Alpha', 'Secret Alpha'], hidden: 'Secret Alpha' });
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the hold', () => container.querySelector('[data-redact-hold]') !== null);
    press('[data-redact-hold-anyway]');
    await settleUntil('the message', () => said() === 'Saved. Download started. 2 things to look at');
    // The hidden words and the second line: the hold told both, and nothing else in the message does now.
    expect(container.querySelector('[data-redact-repeats]')).toBeNull();
    expect(inMessage('[data-redact-check-result]').textContent).toContain('2 things to look at');
  });

  it('Fix it says what it left for the person, after the save is said (PDK-185)', async () => {
    // The hidden words are covered; the end of "Secret" beside the box stays on the person's screen, which Fix it leaves alone.
    const toolbarButton = await openAndBox({ from: [10, 120], to: [60, 300] }, 'Blackout', { lines: ['Secret Alpha'], hidden: 'Secret' });
    await act(async () => { toolbarButton('Download')!.click(); });
    await settleUntil('the hold', () => container.querySelector('[data-redact-hold]') !== null);
    press('[data-redact-hold-fix]');
    await settleUntil('the count, out loud', () => said()!.includes('1 thing to look at'));
    expect(said()).toBe('Saved. Download started. 1 thing to look at');
    expect(inMessage('[data-redact-check-result]').textContent).toContain('1 thing to look at');
  });
});
