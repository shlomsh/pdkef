import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import ScanSkippedNotice, { addSkipped, loneLocked, type SkippedFile } from './ScanSkippedNotice.tsx';

let container: HTMLElement | null = null;
afterEach(() => {
  if (container) { act(() => render(null, container!)); container.remove(); container = null; }
});
function text(files: SkippedFile[]) {
  container = document.createElement('div');
  act(() => render(<ScanSkippedNotice names={files} pageCount={1} />, container!));
  return container.textContent ?? '';
}

describe('ScanSkippedNotice', () => {
  it('says a PDF could not be opened, not that only photos can be scanned', () => {
    const shown = text([{ name: 'a.pdf', reason: 'pdf' }]);
    expect(shown).toContain('a.pdf could not be opened');
    expect(shown).not.toContain('only JPG and PNG');
  });

  it('names every PDF that could not be opened', () => {
    const shown = text([{ name: 'a.pdf', reason: 'pdf' }, { name: 'b.pdf', reason: 'pdf' }]);
    expect(shown).toContain('a.pdf');
    expect(shown).toContain('b.pdf');
    expect(shown).not.toContain('only JPG and PNG');
  });

  it('keeps the type reason and the PDF reason apart', () => {
    const shown = text([{ name: 'c.heic', reason: 'type' }, { name: 'a.pdf', reason: 'pdf' }]);
    expect(shown).toContain('c.heic was skipped: only JPG and PNG');
    expect(shown).toContain('a.pdf could not be opened');
  });
});

const lockedPdf = (name: string): SkippedFile => ({ name, reason: 'locked', locked: { file: new File(['x'], name), bytes: new ArrayBuffer(1) } });

describe('a locked PDF beside pages or other locked PDFs', () => {
  it('names it as password-protected, with the way to Unlock', () => {
    const shown = text([lockedPdf('a.pdf')]);
    expect(shown).toContain('"a.pdf" is password-protected');
    expect(shown).not.toContain('could not be opened');
    expect(container!.querySelector('a')?.getAttribute('href')).toBe('/unlock/');
  });

  it('names every one of several', () => {
    expect(text([lockedPdf('a.pdf'), lockedPdf('b.pdf')])).toContain('a.pdf, b.pdf are password-protected');
  });
});

describe('loneLocked', () => {
  it('is the one locked PDF, and only while there are no pages', () => {
    const heic: SkippedFile = { name: 'c.heic', reason: 'type' };
    expect(loneLocked([heic, lockedPdf('a.pdf')], 0)?.file.name).toBe('a.pdf');
    expect(loneLocked([lockedPdf('a.pdf')], 1)).toBeNull();
    expect(loneLocked([lockedPdf('a.pdf'), lockedPdf('b.pdf')], 0)).toBeNull();
    expect(loneLocked([heic], 0)).toBeNull();
  });
});

describe('addSkipped', () => {
  it('appends without duplicates', () => {
    const a: SkippedFile = { name: 'a.pdf', reason: 'pdf' };
    const b: SkippedFile = { name: 'b.pdf', reason: 'pdf' };
    expect(addSkipped(addSkipped([a], [b]), [a])).toEqual([a, b]);
  });
});
