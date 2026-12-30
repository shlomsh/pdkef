// @vitest-environment jsdom
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { PDFDocument, PDFName, degrees } from '@cantoo/pdf-lib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { noPagesKey, ORIGINAL_WIDTHS } from '../../../test/support/pdfPageTreeFixtures';
import {
  FontUnavailableError,
  FormFlattenError,
  signPdf,
  UnrepresentableTextError
} from './sign.js';
import { http, HttpResponse } from 'msw';
import { serveFonts } from '#editor/adapters/pdf/fontServer.test-helper.ts';
import { server } from '../../../test/support/network.ts';
import { placeOf } from '#editor/export/exportPlace.ts';
import { hasFillableAcroForm } from '#editor/adapters/pdf/pdfObjects.js';
import { getEffectiveTextDirection } from '#editor/text/textDirection.js';
import { hexToRgbFractions } from '#editor/text/imageTint.js';
import { percentToPoints } from '#editor/geometry/coords.ts';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import { combCellCount, combCharacters } from '#editor/text/comb.js';

function getFixtureFile(name = 'num-1.pdf') {
  const filePath = path.resolve(__dirname, '../../../lib/__fixtures__', name);
  const buffer = fs.readFileSync(filePath);
  return new File([buffer], name, { type: 'application/pdf' });
}

// Builds a minimal PDF carrying one AcroForm text field, left unfilled - the
// MOBI-02 scenario: a returned form whose live, empty widget would otherwise
// sit on top of whatever PDkef draws over it. The field's rect roughly
// matches where the tests below place a PDkef text element, so the fixture
// exercises the actual "answer drawn over a form field" case rather than an
// unrelated field and an unrelated text box that happen to share a page.
async function buildAcroFormFixture() {
  const source = await PDFDocument.create();
  const page = source.addPage([400, 500]);
  const form = source.getForm();
  const field = form.createTextField('applicant.name');
  field.addToPage(page, { x: 40, y: 420, width: 200, height: 30 });
  const bytes = await source.save();
  return new File([bytes], 'acroform-fixture.pdf', { type: 'application/pdf' });
}


async function getTextItems(blob) {
  const loadingTask = getDocument({
    data: new Uint8Array(await blob.arrayBuffer()),
    useWorkerFetch: false,
    isEvalSupported: false,
  });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(1);
  const textContent = await page.getTextContent();
  await loadingTask.destroy();
  return textContent.items;
}

const fonts = serveFonts();

describe('sign.js signPdf', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('pageTurns (SIGN-43)', () => {
    async function buildPages(rotations) {
      const source = await PDFDocument.create();
      rotations.forEach((rotation) => {
        const page = source.addPage([200, 300]);
        page.setRotation(degrees(rotation));
      });
      return new File([await source.save()], 'turn.pdf', { type: 'application/pdf' });
    }
    const rotationsOf = async (blob) => {
      const doc = await PDFDocument.load(await blob.arrayBuffer());
      return doc.getPages().map((p) => p.getRotation().angle);
    };

    it('adds the turn to the source rotation, mod 360, and turns element-free pages too', async () => {
      const file = await buildPages([0, 270, 90]);
      const blob = await signPdf(file, [], undefined, { pageTurns: { 0: 1, 1: 1, 2: 2 } });
      expect(await rotationsOf(blob)).toEqual([90, 0, 270]);
    });

    // DEBT-55: a catalog that lost its /Pages loads but throws at the page
    // count; the export repairs it through openPdfDoc's page-tree repair.
    it('exports a file whose page list was lost but one page tree survives', async () => {
      const file = new File([noPagesKey()], 'lost-pages.pdf', { type: 'application/pdf' });
      const out = await PDFDocument.load(await (await signPdf(file, [])).arrayBuffer());
      expect(out.getPages().map((p) => p.getSize().width)).toEqual(ORIGINAL_WIDTHS);
    });

    // PDK-297: pdf.js shows such a page, pdf-lib threw on it, so Download failed every time.
    it('exports a file with a page whose /Annots is not a list', async () => {
      const source = await PDFDocument.create();
      source.addPage([200, 300]).node.set(PDFName.of('Annots'), source.context.obj({}));
      const file = new File([await source.save()], 'annots.pdf', { type: 'application/pdf' });
      const out = await PDFDocument.load(await (await signPdf(file, [])).arrayBuffer());
      expect(out.getPages().map((p) => p.node.Annots())).toEqual([undefined]);
    });

    it('leaves /Rotate untouched without turns', async () => {
      const file = await buildPages([0, 90]);
      expect(await rotationsOf(await signPdf(file, []))).toEqual([0, 90]);
      expect(await rotationsOf(await signPdf(file, [], undefined, { pageTurns: {} }))).toEqual([0, 90]);
    });

    it('draws a rectangle at its percent of the turned frame', async () => {
      const file = await buildPages([0]);
      const rectangle = { id: 'r', type: 'rectangle', pageIndex: 0, left: 10, top: 20, width: 20, height: 10, color: '#1463ff', strokeWidth: 2 };
      const blob = await signPdf(file, [rectangle], undefined, { pageTurns: { 0: 1 } });
      const task = getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useWorkerFetch: false, isEvalSupported: false });
      const page = await (await task.promise).getPage(1);
      expect(page.rotate).toBe(90);
      const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 200, height: 300 }, rotation: 90, userUnit: 1 });
      // The turned page is landscape: 300 wide, 200 tall.
      expect([geometry.width, geometry.height]).toEqual([300, 200]);
      const list = await page.getOperatorList();
      const matches = list.fnArray.filter((fn, i) => fn === OPS.transform
        && geometry.editorToPdf.every((v, k) => Math.abs(list.argsArray[i][k] - v) < 1e-8));
      expect(matches.length).toBe(1);
      await task.destroy();
    });
  });

  it('bakes RTL text so its right edge lands at the stored `left` percent, not its left-start', async () => {
    // num-1.pdf is a 200x200pt page (see __fixtures__).
    const file = getFixtureFile();
    const pdfWidth = 200;

    // The editor stores `left` as the RIGHT-anchor percent for RTL text
    // (DraggableOverlayElement.tsx: `right: 100 - element.left`). left=80 means
    // the box's right edge sits at 80% of the page width from the left.
    const element = {
      id: 'el-rtl',
      type: 'text',
      pageIndex: 0,
      left: 80,
      top: 10,
      text: 'שלום',
      textDirection: 'rtl',
      fontFamily: 'Heebo',
      fontSize: 20,
      color: '#000000'
    };

    const blob = await signPdf(file, [element]);
    const items = await getTextItems(blob);
    // num-1.pdf already has its own "1" text item baked in — find our drawn RTL
    // run specifically (pdfjs tags it `dir: 'rtl'`) rather than assuming index 0.
    const item = items.find((i) => i.dir === 'rtl');
    expect(item).toBeDefined();

    const xStart = item.transform[4];
    const lineWidth = item.width;
    const rightEdge = xStart + lineWidth;
    const expectedRightEdge = percentToPoints(element.left, pdfWidth);

    // The right edge of the drawn glyph run must land at the anchored percent —
    // if the old (left-start) math were still in place, xStart itself would
    // equal expectedRightEdge instead, putting the whole word ~lineWidth points
    // too far right.
    expect(rightEdge).toBeCloseTo(expectedRightEdge, 0);
    expect(xStart).toBeLessThan(expectedRightEdge);
  });

  it('bakes RTL text in a box on a form cell so its right edge lands at the cell\'s right edge, not at `left`', async () => {
    // A box placed on a detected free-text cell (MOBI-11) carries the cell's
    // span as `minWidth` and is left-anchored like a comb: on screen its text
    // is right-aligned inside the cell (DraggableWrapper's min-width plus
    // TextNode's text-align), so the export's pen has to end at
    // left + minWidth, where a free RTL box's would end at `left`.
    const file = getFixtureFile();
    const pdfWidth = 200;
    const element = {
      id: 'el-rtl-cell',
      type: 'text',
      pageIndex: 0,
      left: 20,
      top: 10,
      minWidth: 50,
      text: 'שלום',
      fontFamily: 'Heebo',
      fontSize: 20,
      color: '#000000'
    };

    const blob = await signPdf(file, [element]);
    const items = await getTextItems(blob);
    const item = items.find((i) => i.dir === 'rtl');
    expect(item).toBeDefined();

    // Set in 0.25em (5pt at 20pt) off the wall: the cell has room to spare.
    const rightEdge = item.transform[4] + item.width;
    expect(rightEdge).toBeCloseTo(percentToPoints(element.left + element.minWidth, pdfWidth) - 5, 0);
    expect(item.transform[4]).toBeGreaterThan(percentToPoints(element.left, pdfWidth));
  });

  it('bakes LTR text in a box on a form cell starting just in from `left`, the cell\'s left edge', async () => {
    const file = getFixtureFile();
    const element = {
      id: 'el-ltr-cell', type: 'text', pageIndex: 0, left: 10, top: 10, minWidth: 50,
      text: 'Hello', fontSize: 20, color: '#000000'
    };
    const blob = await signPdf(file, [element]);
    const items = await getTextItems(blob);
    const item = items.find((i) => i.str.includes('Hello'));
    expect(item.transform[4]).toBeCloseTo(percentToPoints(element.left, 200) + 5, 0);
  });

  it('bakes LTR text starting at the stored `left` percent (unaffected by the RTL fix)', async () => {
    const file = getFixtureFile();
    const pdfWidth = 200;

    const element = {
      id: 'el-ltr',
      type: 'text',
      pageIndex: 0,
      left: 10,
      top: 10,
      text: 'Hello',
      textDirection: 'ltr',
      fontSize: 20,
      color: '#000000'
    };

    const blob = await signPdf(file, [element]);
    const items = await getTextItems(blob);
    const item = items.find((i) => i.str.includes('Hello'));
    expect(item).toBeDefined();

    const expectedLeftEdge = percentToPoints(element.left, pdfWidth);
    expect(item.transform[4]).toBeCloseTo(expectedLeftEdge, 0);
  });

  it('falls back to the same font family\'s Regular weight (not Helvetica) when a handwriting font has no Bold file', async () => {
    const file = getFixtureFile();
    const element = {
      id: 'el-bold-handwriting',
      type: 'text',
      pageIndex: 0,
      left: 10,
      top: 10,
      text: 'Signed',
      // Caveat, Dancing Script, Kalam and Mali all ship real Bold files now
      // (see CLAUDE.md's font-face guidance), so this fallback path needs a
      // family that genuinely still has none anywhere upstream. Great Vibes
      // and Sacramento (and Gveret Levin, Pacifico) qualify.
      fontFamily: 'Great Vibes',
      fontWeight: 'bold',
      fontSize: 20,
      color: '#000000'
    };

    // Should not throw despite GreatVibes-Bold.ttf not existing in public/fonts/.
    const blob = await signPdf(file, [element]);
    expect(blob).toBeInstanceOf(Blob);

    // The manifest knows the face is absent, so export goes straight to the
    // Regular file of the SAME family without a guaranteed-404 probe.
    const requestedFiles = fonts.requested();
    expect(requestedFiles.some((u) => u.includes('GreatVibes-Bold.ttf'))).toBe(false);
    expect(requestedFiles.some((u) => u.includes('GreatVibes-Regular.ttf'))).toBe(true);
  });

  describe('a comment exports as a standard annotation only (SIGN-44)', () => {
    const passageComment = (comment) => ({
      id: 'c-1', type: 'comment', pageIndex: 0, left: 10, top: 20, width: 50, height: 5, comment,
      anchor: { kind: 'passage', bands: [{ left: 0, top: 0, width: 100, height: 100 }] },
    });

    it('keeps the full text, emoji included, in /Contents and adds no page', async () => {
      const blob = await signPdf(getFixtureFile(), [passageComment('great \u{1F44D}')]);
      const doc = await PDFDocument.load(await blob.arrayBuffer());
      const base = await PDFDocument.load(await getFixtureFile().arrayBuffer());
      expect(doc.getPageCount()).toBe(base.getPageCount());
      const annots = doc.getPage(0).node.Annots();
      let contents = '';
      for (let i = 0; i < annots.size(); i++) {
        const c = doc.context.lookup(annots.get(i)).get(PDFName.of('Contents'));
        if (c && c.decodeText && c.decodeText().includes('great')) contents = c.decodeText();
      }
      expect(contents).toBe('great \u{1F44D}');
    });
  });

  it('refuses an unavailable selected family instead of silently exporting Latin text in Arimo', async () => {
    server.use(http.get('/fonts/Pacifico-Regular.ttf', () => new HttpResponse(null, { status: 503 })));
    const file = getFixtureFile();
    const element = {
      id: 'el-offline-font', type: 'text', pageIndex: 0, left: 10, top: 10,
      text: 'Signed offline', fontFamily: 'Pacifico', fontSize: 20, color: '#000000',
    };

    const refused = await signPdf(file, [element]).catch((error) => error);
    expect(refused).toMatchObject({ name: 'FontUnavailableError', family: 'Pacifico' });
    // The export's report says why the font could not be had.
    expect(placeOf(refused)).toMatchObject({ stage: 'fonts', font: 'Pacifico', font_why: 'http_status', status: 503 });
    expect(FontUnavailableError.prototype).toBeInstanceOf(Error);
    expect(fonts.requested().some((name) => name.includes('Arimo-Regular.ttf'))).toBe(false);
  });

  it('stops waiting for a font that never arrives and takes the same refusal path (PDK-147)', async () => {
    let asked = false;
    server.use(http.get('/fonts/Pacifico-Regular.ttf', () => { asked = true; return new Promise(() => {}); }));
    const element = {
      id: 'el-hung-font', type: 'text', pageIndex: 0, left: 10, top: 10,
      text: 'Signed hung', fontFamily: 'Pacifico', fontSize: 20, color: '#000000',
    };
    const file = getFixtureFile();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      const done = expect(signPdf(file, [element])).rejects.toMatchObject({ name: 'FontUnavailableError', family: 'Pacifico' });
      // Real time passes to open the file and start the request; the fake clock then jumps the deadline.
      await vi.waitFor(() => expect(asked).toBe(true));
      await vi.advanceTimersByTimeAsync(20_000);
      await done;
    } finally {
      vi.useRealTimers();
    }
  });

  describe('refuses rather than silently drop characters no bundled font can draw (H5)', () => {
    // Chinese, then Pashto, were this suite's example in turn, and each
    // stopped being genuinely unrepresentable as its font landed (Noto Sans
    // SC/TC covering shared Han characters, see fonts.js's CATALOGUE comment;
    // Scheherazade New covering Pashto's eleven extra letters). Emoji is the
    // one fixture stable against the catalogue growing (see the old board, git history).
    it('throws UnrepresentableTextError naming the characters, instead of returning a PDF missing them', async () => {
      const file = getFixtureFile();
      const element = {
        id: 'el-emoji',
        type: 'text',
        pageIndex: 0,
        left: 10,
        top: 10,
        text: '😀🎉',
        fontFamily: 'Heebo',
        fontSize: 20,
        color: '#000000'
      };

      await expect(signPdf(file, [element])).rejects.toBeInstanceOf(UnrepresentableTextError);
      const error = await signPdf(file, [element]).catch((e) => e);
      expect(error.characters).toEqual(['😀', '🎉']);
    });

    it('reports which page to look on, so a long document is actionable', async () => {
      const file = getFixtureFile();
      const element = {
        id: 'el-emoji', type: 'text', pageIndex: 0, left: 10, top: 10,
        text: '😀🎉', fontFamily: 'Heebo', fontSize: 20, color: '#000000'
      };
      const error = await signPdf(file, [element]).catch((e) => e);
      // 1-based, matching what the page navigation shows the user.
      expect(error.pageNumbers).toEqual([1]);
    });

    it('judges only the comb cells that are actually drawn, not the whole string', async () => {
      const file = getFixtureFile();
      // A comb renders slice(0, cellCount) and ignores the overflow, so an
      // unrepresentable character past the last cell never reaches the page
      // and must not refuse the document.
      const element = {
        id: 'el-comb', type: 'text', pageIndex: 0, left: 10, top: 10,
        width: 20, comb: true, combCells: 4,
        text: 'שלום 😀🎉', fontFamily: 'Heebo', fontSize: 20, color: '#000000'
      };
      const combCells = combCellCount(element);
      // Non-vacuity: the emoji really is beyond the drawn cells, and really
      // is unrepresentable - otherwise this passes for the wrong reason.
      expect(combCharacters(element).slice(0, combCells).join('')).not.toContain('😀');
      expect(combCharacters(element).length).toBeGreaterThan(combCells);

      await expect(signPdf(file, [element])).resolves.toBeInstanceOf(Blob);
    });

    it('refuses the whole document rather than writing the elements that come before the bad one', async () => {
      const file = getFixtureFile();
      const goodElement = {
        id: 'el-good', type: 'text', pageIndex: 0, left: 10, top: 10,
        text: 'שלום', fontFamily: 'Heebo', fontSize: 20, color: '#000000'
      };
      const badElement = {
        id: 'el-bad', type: 'text', pageIndex: 0, left: 10, top: 60,
        text: '😀🎉', fontFamily: 'Heebo', fontSize: 20, color: '#000000'
      };

      // The good element is first in the array; if the pre-pass only checked
      // as it went (or ran after serializing), this would resolve with a PDF
      // that already has "שלום" baked in rather than refusing outright.
      await expect(signPdf(file, [goodElement, badElement])).rejects.toBeInstanceOf(UnrepresentableTextError);
    });

    it('does not flag ordinary Hebrew, Latin or digits - no false positive', async () => {
      const file = getFixtureFile();
      const element = {
        id: 'el-clean', type: 'text', pageIndex: 0, left: 10, top: 10,
        text: 'רחוב 17, Tel Aviv', fontFamily: 'Heebo', fontSize: 20, color: '#000000'
      };

      const blob = await signPdf(file, [element]);
      expect(blob).toBeInstanceOf(Blob);
    });

    it('reports only the one unrepresentable character in an otherwise-clean Hebrew line', async () => {
      const file = getFixtureFile();
      const element = {
        id: 'el-emoji', type: 'text', pageIndex: 0, left: 10, top: 10,
        text: 'שלום 😀', fontFamily: 'Heebo', fontSize: 20, color: '#000000'
      };

      const error = await signPdf(file, [element]).catch((e) => e);
      expect(error).toBeInstanceOf(UnrepresentableTextError);
      expect(error.characters).toEqual(['😀']);
    });
  });

  describe('MOBI-02: flattens a source AcroForm on export', () => {
    it('removes the live AcroForm and its widget annotations, keeping the drawn text', async () => {
      const file = await buildAcroFormFixture();
      const element = {
        id: 'el-answer', type: 'text', pageIndex: 0, left: 10, top: 10,
        text: 'Jane Doe', fontFamily: 'Arimo', fontSize: 14, color: '#000000',
      };

      const blob = await signPdf(file, [element]);

      const output = await PDFDocument.load(await blob.arrayBuffer());
      // No fillable field left, and no widget annotations left on the page to
      // paint an empty box over the answer - the whole point of MOBI-02. (An
      // empty `/AcroForm` dict with a `/DR` resources entry can legitimately
      // survive flatten() - pdf-lib doesn't delete the catalog entry itself -
      // so the field count is the meaningful assertion, not dict presence.)
      expect(hasFillableAcroForm(output)).toBe(false);
      expect(output.getForm().getFields()).toHaveLength(0);
      const annots = output.getPage(0).node.Annots();
      expect(annots === undefined || annots.size() === 0).toBe(true);

      // The answer PDkef drew is still there, and still text (not rasterized).
      const items = await getTextItems(blob);
      expect(items.map((item) => item.str).join('')).toContain('Jane Doe');
    });

    it('is inert on a document with no AcroForm - the common case - never calling getForm()', async () => {
      const getFormSpy = vi.spyOn(PDFDocument.prototype, 'getForm');
      const file = getFixtureFile();
      const element = {
        id: 'el-plain', type: 'text', pageIndex: 0, left: 10, top: 10,
        text: 'No form here', fontFamily: 'Arimo', fontSize: 14, color: '#000000',
      };

      const blob = await signPdf(file, [element]);

      expect(blob).toBeInstanceOf(Blob);
      // hasFillableAcroForm's whole point is answering this without ever
      // calling getForm() - which would strip XFA data as a side effect on a
      // hybrid document, and which is unnecessary work on the common case of
      // no form at all (both `__fixtures__/` PDFs used across this epic have
      // none, per MOBI-03).
      expect(getFormSpy).not.toHaveBeenCalled();
    });

    it('hasFillableAcroForm itself agrees: false for the plain fixture, true once a field is added', async () => {
      const plainDoc = await PDFDocument.load(await getFixtureFile().arrayBuffer());
      expect(hasFillableAcroForm(plainDoc)).toBe(false);

      const formDoc = await PDFDocument.load(await (await buildAcroFormFixture()).arrayBuffer());
      expect(hasFillableAcroForm(formDoc)).toBe(true);
    });

    it('fails loudly with FormFlattenError, rather than silently exporting the unflattened form, when a widget appearance cannot be drawn', async () => {
      const doc = await PDFDocument.load(await (await buildAcroFormFixture()).arrayBuffer());
      const annots = doc.getPage(0).node.Annots();
      // Undrawable: the /AP /N stream exists (so nothing regenerates it) but has no /BBox.
      const widget = doc.context.lookup(annots.get(0));
      const normal = doc.context.lookup(doc.context.lookup(widget.get(PDFName.of('AP'))).get(PDFName.of('N')));
      normal.dict.delete(PDFName.of('BBox'));
      const file = new File([await doc.save()], 'no-ap.pdf', { type: 'application/pdf' });
      const element = {
        id: 'el-answer', type: 'text', pageIndex: 0, left: 10, top: 10,
        text: 'Jane Doe', fontFamily: 'Arimo', fontSize: 14, color: '#000000',
      };

      const error = await signPdf(file, [element]).catch((e) => e);
      expect(error).toBeInstanceOf(FormFlattenError);
      expect(error.name).toBe('FormFlattenError');
      expect(error.message).toContain('1 of 1');
    });
  });
});

describe('sign.js pure functions', () => {
  describe('hexToRgbFractions', () => {
    it('should convert standard hex colors correctly', () => {
      expect(hexToRgbFractions('#000000')).toEqual({ r: 0, g: 0, b: 0 });
      expect(hexToRgbFractions('#ffffff')).toEqual({ r: 1, g: 1, b: 1 });
      expect(hexToRgbFractions('#ff0000')).toEqual({ r: 1, g: 0, b: 0 });
    });

    it('should handle hex colors without the # prefix', () => {
      expect(hexToRgbFractions('00ff00')).toEqual({ r: 0, g: 1, b: 0 });
    });

    it('should return black for invalid or undefined input if fallback is not provided', () => {
      expect(hexToRgbFractions(undefined)).toEqual({ r: 0, g: 0, b: 0 });
      expect(hexToRgbFractions(null)).toEqual({ r: 0, g: 0, b: 0 });
      expect(hexToRgbFractions('invalid')).toEqual({ r: 0, g: 0, b: 0 });
    });

    it('should use the provided fallback color', () => {
      expect(hexToRgbFractions(null, '#0000ff')).toEqual({ r: 0, g: 0, b: 1 });
    });
  });

  describe('getEffectiveTextDirection', () => {
    it('should return ltr by default for empty or latin text', () => {
      expect(getEffectiveTextDirection({ type: 'text', text: '' })).toBe('ltr');
      expect(getEffectiveTextDirection({ type: 'text', text: 'Hello world' })).toBe('ltr');
    });

    it('should return rtl for hebrew or arabic text', () => {
      expect(getEffectiveTextDirection({ type: 'text', text: 'שלום' })).toBe('rtl');
      expect(getEffectiveTextDirection({ type: 'text', text: 'مرحبا' })).toBe('rtl');
    });

    it('starts empty text in its seeded (the document\'s) direction (SIGN-34)', () => {
      expect(getEffectiveTextDirection({ type: 'text', text: '', textDirection: 'rtl' })).toBe('rtl');
    });

    it('should render digits and date/ID punctuation left-to-right regardless of a stale or inherited textDirection', () => {
      // A numeric field placed right after a Hebrew one otherwise inherits
      // that element's remembered direction and renders backwards/right-
      // anchored, even though "27/05/2008" has no Hebrew in it at all.
      expect(getEffectiveTextDirection({ type: 'text', text: '123', textDirection: 'rtl' })).toBe('ltr');
      expect(getEffectiveTextDirection({ type: 'text', text: '327-69-8221', textDirection: 'rtl' })).toBe('ltr');
      expect(getEffectiveTextDirection({ type: 'text', text: '27/05/2008', textDirection: 'rtl' })).toBe('ltr');
    });

    it('should treat every non-RTL script as left-to-right, not just Latin', () => {
      // Devanagari/Thai/Cyrillic/Greek/CJK have no RTL character in them, so
      // they must resolve to ltr on their own rather than inheriting the
      // direction of the element edited before them.
      for (const text of ['नमस्ते भारत', 'สวัสดี', 'Привет', 'Γειά σου', 'こんにちは']) {
        expect(getEffectiveTextDirection({ type: 'text', text, textDirection: 'rtl' })).toBe('ltr');
      }
    });

    it('should let typed language direction override the fallback direction', () => {
      expect(getEffectiveTextDirection({ type: 'text', text: 'Hello', textDirection: 'rtl' })).toBe('ltr');
      expect(getEffectiveTextDirection({ type: 'text', text: 'שלום', textDirection: 'ltr' })).toBe('rtl');
      expect(getEffectiveTextDirection({ type: 'text', text: 'Hello שלום' })).toBe('ltr');
      expect(getEffectiveTextDirection({ type: 'text', text: 'שלום Hello' })).toBe('rtl');
    });
  });

  /**
   * W6 extraction guard (docs/wysiwyg-text-architecture.md §7, §9 guardrail
   * 4): round-trip the produced PDF through BOTH `pdftotext` and pdf.js and
   * assert the extracted codepoint sequence against the typed text. Two
   * extractors on purpose - §7 measured that they disagree with each other,
   * so a single-extractor guard would have called today's pre-W6 behaviour
   * fine.
   *
   * What each extractor is actually held to, and why the two assertions
   * differ:
   *
   * - `pdftotext` is the extractor `/ActualText` was written for (poppler
   *   runs its own bidi over the field - see drawShapedRun's doc comment in
   *   text.ts). Every corpus case below is asserted to extract EXACTLY the
   *   typed text (mod the directional formatting characters, U+202A-U+202E
   *   / U+2066-U+2069, that `pdftotext -layout` itself inserts around a
   *   bidi run for terminal display - those are pdftotext's own presentation
   *   marks, never present in what was typed, and stripping them is the
   *   correct normalization for a content comparison, not a weakening of it).
   *   This is the actual thing W6 buys.
   * - pdf.js IGNORES `/ActualText` entirely (§7), so this guard cannot and
   *   does not assert pdf.js output equals the typed text for every case -
   *   that would be asserting something W6 does not and cannot fix, and
   *   would misrepresent the feature. Latin and Arabic here have no
   *   composition/reordering step to disagree over, so pdf.js's answer does
   *   already equal the typed text and is asserted as such (a real
   *   regression signal: if this ever stops holding, drawShapedRun's glyph
   *   draw order changed). Hebrew and the mixed-direction case are asserted
   *   against pdf.js's exact KNOWN-DIVERGENT output (decomposed marks
   *   reordered per cluster; bidi runs concatenated in visual, not typed,
   *   order) - unchanged before and after W6, and pinned here so a future
   *   change can't silently make it worse without a failing test noticing.
   */
  describe('W6 /ActualText extraction guard (docs/wysiwyg-text-architecture.md §7)', () => {
    // Bidi formatting characters pdftotext's own `-layout` mode inserts
    // around a directional run for terminal display - not content, and never
    // present in typed text. Stripping them is what makes the comparison
    // honest rather than the comparison finding a false negative.
    const BIDI_FORMATTING_CHARS = /[‎‏‪-‮⁦-⁩]/g;

    let pdftotextAvailable = false;
    try {
      execFileSync('which', ['pdftotext'], { stdio: 'ignore' });
      pdftotextAvailable = true;
    } catch {
      // eslint-disable-next-line no-console
      console.warn(
        '[W6 extraction guard] `pdftotext` (poppler-utils) not found on PATH - ' +
        'the pdftotext half of this guard is SKIPPED, not faked. Install ' +
        'poppler-utils (e.g. `brew install poppler`) to run it locally; ' +
        'adding it as a CI dependency is a decision for a human, not this test.',
      );
    }
    const itPdftotext = pdftotextAvailable ? it : it.skip;

    function extractPdftotextText(buffer) {
      const tmpPath = path.join(os.tmpdir(), `pdkef-w6-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
      fs.writeFileSync(tmpPath, buffer);
      try {
        const raw = execFileSync('pdftotext', ['-layout', tmpPath, '-'], { encoding: 'utf8' });
        return raw.replace(BIDI_FORMATTING_CHARS, '');
      } finally {
        fs.unlinkSync(tmpPath);
      }
    }

    // num-1.pdf (the fixture every case below signs onto) already carries a
    // baked-in "1" text item of its own (see getFixtureFile's doc comment
    // elsewhere in this file) - pdf.js reports it as items[0], with an empty
    // items[1] pdf.js itself inserts between text runs. Drop both so only
    // the glyphs this test actually drew are compared.
    function drawnPdfJsItems(items) {
      return items.filter((item) => item.str !== '').slice(1);
    }

    itPdftotext('keeps an authored Persian ZWNJ in searchable exported text', async () => {
      const typed = 'می\u200Cروم';
      const file = getFixtureFile();
      const blob = await signPdf(file, [{
        id: 'el-persian-zwnj', type: 'text', pageIndex: 0, left: 50, top: 10,
        text: typed, textDirection: 'rtl', fontFamily: 'Scheherazade New',
        fontSize: 20, color: '#000000',
      }]);
      const extracted = extractPdftotextText(Buffer.from(await blob.arrayBuffer()));
      expect(extracted).toContain(typed);
    });

    const corpus = [
      // The measured case from §7: Hebrew niqud, composed to presentation
      // forms for shaping and decomposed again for extraction.
      { name: 'Hebrew (בְּרֵאשִׁית, Arimo)', text: 'בְּרֵאשִׁית', fontFamily: 'Arimo', textDirection: 'rtl', pdfJsExpected: 'ּבְרֵאׁשִית' },
      // Plain LTR Latin: no composition, no bidi reordering - both
      // extractors should already agree with the typed text on this one.
      { name: 'Latin (Hello World, Arimo)', text: 'Hello World', fontFamily: 'Arimo', textDirection: 'ltr', pdfJsExpected: 'Hello World' },
      // Mixed-direction (H6's own corpus): an RTL paragraph with an embedded
      // LTR digit run. pdftotext must recover the typed logical order;
      // pdf.js concatenates in VISUAL draw order (digits, then the Hebrew
      // word), which is why its expected string here is NOT the typed one.
      { name: 'mixed direction (רחוב 17, Heebo)', text: 'רחוב 17', fontFamily: 'Heebo', textDirection: 'rtl', pdfJsExpected: '17 רחוב' },
      // Arabic: RTL, no niqud-style marks to reorder in this word, so both
      // extractors already agree with the typed text.
      { name: 'Arabic (مرحبا, Scheherazade New)', text: 'مرحبا', fontFamily: 'Scheherazade New', textDirection: 'rtl', pdfJsExpected: 'مرحبا' },
      // FONT-09: an RTL run paints mirrored brackets, as the screen does.
      // /ActualText keeps the typed ones, so pdftotext recovers exactly what
      // was typed. pdf.js reads the ink's own codepoints and reverses them
      // without mirroring back, so its brackets come out swapped.
      { name: 'RTL brackets (א(ב), Heebo)', text: 'א(ב)', fontFamily: 'Heebo', textDirection: 'rtl', pdfJsExpected: 'א)ב(' },
    ];

    for (const testCase of corpus) {
      describe(testCase.name, () => {
        itPdftotext('extracts exactly the typed text via pdftotext', async () => {
          const file = getFixtureFile();
          const element = {
            id: 'el-w6', type: 'text', pageIndex: 0, left: 50, top: 10,
            text: testCase.text, textDirection: testCase.textDirection,
            fontFamily: testCase.fontFamily, fontSize: 20, color: '#000000',
          };
          const blob = await signPdf(file, [element]);
          const extracted = extractPdftotextText(Buffer.from(await blob.arrayBuffer()));
          expect(extracted).toContain(testCase.text);
        });

        it('matches pdf.js\'s known extraction (unaffected by /ActualText, which pdf.js ignores)', async () => {
          const file = getFixtureFile();
          const element = {
            id: 'el-w6', type: 'text', pageIndex: 0, left: 50, top: 10,
            text: testCase.text, textDirection: testCase.textDirection,
            fontFamily: testCase.fontFamily, fontSize: 20, color: '#000000',
          };
          const blob = await signPdf(file, [element]);
          const items = await getTextItems(blob);
          const joined = drawnPdfJsItems(items).map((item) => item.str).join('');
          expect(joined).toBe(testCase.pdfJsExpected);
        });
      });
    }
  });
});
