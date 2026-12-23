import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { glideBack, glideToPassage, scrollToPassage } from './revealPassage.ts';

let workspace: HTMLElement;
let board: HTMLElement;
let passage: HTMLElement;

/** Gives the passage its place with the board at rest; it moves with the board, as on a page. */
function at(top: number, left = 60) {
  passage.getBoundingClientRect = () => {
    const [x = 0, y = 0] = board.style.translate.split(' ').map((v) => parseFloat(v) || 0);
    return { top: top + y, bottom: top + 10 + y, left: left + x, right: left + 100 + x } as DOMRect;
  };
}

beforeEach(() => {
  document.body.innerHTML = '<div data-tool-shell></div><div data-workspace><div data-fullscreen-part="board"><p></p></div></div>';
  workspace = document.querySelector('[data-workspace]')!;
  board = document.querySelector('[data-fullscreen-part]')!;
  passage = document.querySelector('p')!;
  document.querySelector('[data-tool-shell]')!.getBoundingClientRect = () => ({ top: 114, height: 90 }) as DOMRect;
});
afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks(); });

describe('glideToPassage', () => {
  it('moves the board until the passage is in the middle of the room above the sheet, and lands there again when asked twice', () => {
    at(395);
    glideToPassage(passage, 200);
    expect(board.style.translate).toBe('0px -300px');
    glideToPassage(passage, 200);
    expect(board.style.translate).toBe('0px -300px');
    // The keyboard goes down: the passage shows from where the person left the page.
    glideToPassage(passage, 600);
    expect(board.style.translate).toBe('');
  });

  it('brings in a passage off to the side of a zoomed page', () => {
    at(95, innerWidth + 50);
    glideToPassage(passage, 200);
    expect(board.style.translate).toBe(`-${innerWidth / 2 + 100}px`);
  });

  it('glideBack puts the page back', () => {
    at(395);
    glideToPassage(passage, 200);
    glideBack();
    expect(board.style.translate).toBe('');
  });
});

describe('scrollToPassage', () => {
  // The numbers of a page still gliding back from the sheet: the passage counts from where it will come to rest.
  it('scrolls the window for a passage the pane covers, by its place at rest', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom does not scroll
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    at(595);
    board.style.translate = '0px -400px';
    scrollToPassage(passage, 510);
    // To the middle of the room between the stuck tool card (90) and the pane.
    expect(scrollBy).toHaveBeenCalledWith({ top: 300, left: 0 });
    at(300);
    scrollToPassage(passage, 510);
    expect(scrollBy).toHaveBeenCalledOnce();
  });

  it('in full screen scrolls the workspace, under its own top padding', () => {
    workspace.setAttribute('data-fullscreen', '');
    workspace.style.paddingTop = '88px';
    const scrolled: unknown[] = [];
    workspace.scrollBy = (to?: unknown) => { scrolled.push(to); };
    at(595);
    scrollToPassage(passage, 512);
    expect(scrolled).toEqual([{ top: 300, left: 0 }]);
  });
});
