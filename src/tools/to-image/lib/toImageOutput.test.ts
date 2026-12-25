// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { unzipSync } from 'fflate';
import '../../../test/support/realPdfjs.ts';
import { planForFile, rotateEntry, withIncludedPages } from '#lib/pages/pagePlan.ts';
import { englishToImageMessages } from '../messages';

// The real converter runs on jsdom's real canvas and real pdf.js; the spy only sees what buildImages asked of it.
vi.mock('./toImage.js', { spy: true });

import { convertPdfToImages as convert, readPageSizes } from './toImage.js';
import { AUTO_BUILD_PAGE_LIMIT, autoBuilds, buildImages, formatName, imageLabels, imagesMade, loweredTallImageDpi } from './toImageOutput.ts';

// A real PDF of `count` small pages, named report.pdf.
async function reportOf(count: number) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < count; i += 1) doc.addPage([100, 100]);
  return new File([await doc.save()], 'report.pdf', { type: 'application/pdf' });
}

describe('imagesMade and autoBuilds', () => {
  it('counts one image per page, or one for the tall image', () => {
    expect(imagesMade(5, 'separate')).toBe(5);
    expect(imagesMade(5, 'concatenated')).toBe(1);
    expect(imagesMade(0, 'concatenated')).toBe(0);
  });

  it('builds in the background up to the page limit and not above it', () => {
    expect(autoBuilds(AUTO_BUILD_PAGE_LIMIT)).toBe(true);
    expect(autoBuilds(AUTO_BUILD_PAGE_LIMIT + 1)).toBe(false);
  });
});

describe('loweredTallImageDpi (PDK-253)', () => {
  const letters = (count: number) => Array.from({ length: count }, () => ({ width: 612, height: 792 }));
  const plan = (count: number) => planForFile(0, count);

  it('is null while the stack keeps the quality asked', () => {
    expect(loweredTallImageDpi(plan(5), letters(5), 2)).toBeNull();
  });

  it('says what forty letter pages come out at, whatever quality was asked', () => {
    for (const scale of [1, 2, 3]) expect(loweredTallImageDpi(plan(40), letters(40), scale)).toEqual({ dpi: 37, separateKeeps: true });
  });

  it('counts only the included pages', () => {
    expect(loweredTallImageDpi(withIncludedPages(plan(40), [1, 2, 3]), letters(40), 2)).toBeNull();
  });

  it('measures a turned page as it will be drawn', () => {
    const wide = Array.from({ length: 2 }, () => ({ width: 4000, height: 500 }));
    expect(loweredTallImageDpi(plan(2), wide, 2)).toBeNull();
    const turned = rotateEntry(rotateEntry(plan(2), '0:0', 90), '0:1', 90);
    expect(loweredTallImageDpi(turned, wide, 3)?.dpi).toBe(147);
  });

  it('does not promise full quality one page at a time when a page alone is too large too', () => {
    const photos = [{ width: 3024, height: 4032 }, { width: 612, height: 792 }];
    expect(loweredTallImageDpi(plan(2), photos, 2)?.separateKeeps).toBe(false);
    expect(loweredTallImageDpi(plan(2), photos, 1)?.separateKeeps ?? true).toBe(true);
  });

  it('says nothing for one page: that is an ordinary image, never lowered', () => {
    expect(loweredTallImageDpi(plan(1), [{ width: 20_000, height: 20_000 }], 2)).toBeNull();
  });
});

describe('readPageSizes', () => {
  it('reads every page as it is shown, its own rotation included', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([100, 200]);
    doc.addPage([100, 200]).setRotation({ type: 'degrees' as never, angle: 90 });
    const file = new File([await doc.save()], 'two.pdf', { type: 'application/pdf' });
    expect(await readPageSizes(file)).toEqual([{ width: 100, height: 200 }, { width: 200, height: 100 }]);
  });
});

describe('buildImages', () => {
  it('asks for the included pages, each with the plan\'s rotation', async () => {
    const plan = rotateEntry(withIncludedPages(planForFile(0, 5), [2, 4]), '0:3', 90);
    await buildImages(await reportOf(5), plan, { format: 'image/png', scale: 2, layout: 'separate' });
    expect(vi.mocked(convert).mock.calls.at(-1)?.[1]).toMatchObject({ format: 'image/png', scale: 2, layout: 'separate', pages: '2, 4', rotations: { 4: 90 } });
  });

  it('several images come back as parts that remember their source page', async () => {
    const built = await buildImages(await reportOf(5), withIncludedPages(planForFile(0, 5), [2, 4]), { format: 'image/png', scale: 1, layout: 'separate' });
    expect(built).toMatchObject({ pageCount: 2, parts: [{ filename: 'report-page-2.png', pageNumber: 2 }, { filename: 'report-page-4.png', pageNumber: 4 }] });
    expect(Object.keys(unzipSync(new Uint8Array(await built.blob.arrayBuffer())))).toEqual(['report-page-2.png', 'report-page-4.png']);
  });

  it('one image comes back as a blob, whether one page or the tall image', async () => {
    const built = await buildImages(await reportOf(3), planForFile(0, 3), { format: 'image/png', scale: 1, layout: 'concatenated' });
    expect(built.blob.type).toBe('image/png');
    expect(built.parts).toBeUndefined();
    expect(built.pageCount).toBe(3);
  });
});

describe('formatName and imageLabels', () => {
  it('names the format as people write it', () => {
    expect(formatName('image/jpeg')).toBe('JPG');
    expect(formatName('image/png')).toBe('PNG');
  });

  it('labels Download and Saved by how many images there are', () => {
    expect(imageLabels(1, 'PNG', englishToImageMessages)).toEqual({ downloadLabel: 'Download PNG', savedLabel: 'Saved' });
    expect(imageLabels(7, 'JPG', englishToImageMessages)).toEqual({ downloadLabel: 'Download 7 JPGs', savedLabel: 'Saved 7 JPGs' });
  });
});
