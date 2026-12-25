import { degrees } from '@cantoo/pdf-lib';
import * as fontkit from './fontkitEngine.ts';
import { resolveCommentBoxes } from '#editor/comments/anchors.ts';
import { drawElements } from '#editor/export/drawElements.ts';
import { findUnrepresentableCharacters } from './textCoverage.js';
import { embeddedFontFile, resolveTypography } from '#editor/text/fonts.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed } from '#lib/telemetry/failed.ts';
import { notePlace } from '#editor/export/exportPlace.ts';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { CodeError } from '#lib/telemetry/diagnosedError.ts';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { applyRotation } from '#lib/pages/pageOps.js';
import { flattenDoc } from './flatten.js';

/** A font file did not arrive within its time limit. */
class SignFontFetchTimedOut extends CodeError {
  constructor({ limitMs, font }) {
    super('SignFontFetchTimedOut', 'The font download timed out', { asset: 'font', font }, { limitMs });
  }
}

/** The server answered a font request with something other than the file. */
class SignFontNotServed extends CodeError {
  constructor({ font, status }) {
    super('SignFontNotServed', 'a font file was not served', { asset: 'font', font, status });
  }
}

/** Whether the offline copy holds the file, where the browser can say. */
async function isCached(url) {
  try {
    return !!await globalThis.caches?.match(url);
  } catch {
    // expected: blocked storage, the fact is then left out
    return undefined;
  }
}

/** Why a font could not be had, as facts: offline, the HTTP status, timed out, or the file itself; and whether a cached copy exists. */
async function fontFailure(error, fileName) {
  const why = error instanceof SignFontNotServed ? 'http_status'
    : error instanceof SignFontFetchTimedOut ? 'timed_out'
    : navigator.onLine === false ? 'offline'
    : error instanceof TypeError && /fetch|load failed|network/i.test(error.message) ? 'network'
    : 'broke';
  const cached = await isCached(`/fonts/${fileName}`);
  return { font_why: why, ...(error instanceof SignFontNotServed ? { status: error.facts.status } : {}), ...(cached === undefined ? {} : { cached }) };
}

/**
 * Thrown by signPdf's coverage pre-pass (docs/hebrew-text-shaping-export.md,
 * "Layer 3") before any element is serialized, so a document with a character
 * no bundled font can draw for it is refused whole rather than downloaded
 * with that content silently missing. `characters` is deduplicated, in
 * first-seen order, for the caller to name in its own message.
 */
export class UnrepresentableTextError extends Error {
  constructor(characters, pageNumbers = []) {
    super(`No bundled font can draw: ${characters.join(', ')}`);
    this.name = 'UnrepresentableTextError';
    this.characters = characters;
    // 1-based page numbers, so the message can point at where to look. A
    // document refused without saying where is one the user cannot act on.
    this.pageNumbers = pageNumbers;
  }
}

/** A selected bundled face could not be loaded; never substitute silently. */
export class FontUnavailableError extends Error {
  constructor(family) {
    super(`${family} is not available for PDF export`);
    this.name = 'FontUnavailableError';
    this.family = family;
  }
}

export { FormFlattenError } from './flatten.js';

// The coverage policy - which elements get judged, which of their characters
// actually reach the page, and which font each resolves to - lives in
// textCoverage.js, so the editor's while-typing warning runs the exact same
// rule as this refusal. See that file's header for why the two must not fork.

// pdf-lib exposes CropBox/MediaBox/Rotate at the page API, but not /UserUnit.
// Read that one numeric page attribute through the library's typed low-level
// objects, including an inherited value when present. Invalid producer output
// falls back to the PDF default of 1, matching pdf.js.
// Export policy (MOBI-02): a source PDF that carries an AcroForm is flattened
// before any of PDkef's own content is drawn. Without this, every widget
// annotation ships intact and still empty, and most viewers paint widget
// annotations above ordinary page content - so the recipient can open the
// returned form and see a live, empty field box covering the text PDkef just
// drew. The sender never sees this: pdf.js paints widget appearances as page
// content in the editor's own canvas. Flattening removes that gap and is
// almost always what a recipient wants from a returned form; the tradeoff
// (the document stops being fillable) is accepted because the answers are
// already baked into page content by the time export runs. See
// MOBI-02 for the two alternatives considered and rejected.
//
// Each element is baked through its registry owner by `drawElements` (src/editor/export).
// Document loading, font caching, page turns, coverage and flattening stay here.
// `pageTurns` (SIGN-43) maps a page index to the extra clockwise quarter turns the
// person gave it; elements are stored in percent of that turned page.
/**
 * `onStage` says where the run is (`open`, `fonts`, `draw`...), with the mark and page while drawing. The same
 * place is noted on a thrown error (`placeOf`), for its report.
 * @param {*} file
 * @param {*} sourceElements
 * @param {((progress: number) => void) | undefined} onProgress
 * @param {{ pageTurns?: Readonly<Record<number, 1 | 2 | 3>>, onStage?: (place: Record<string, string | number>) => void }} [options]
 */
export async function signPdf(file, sourceElements, onProgress, { pageTurns = {}, onStage } = {}) {
  let place = {};
  const at = (stage, more) => {
    place = { stage, ...more };
    onStage?.(place);
  };
  try {
    return await sign(file, sourceElements, onProgress, pageTurns, at);
  } catch (error) {
    // expected: not swallowed, rethrown unchanged with where the run was
    notePlace(error, place);
    throw error;
  }
}

async function sign(file, sourceElements, onProgress, pageTurns, at) {
  // `repair`: a catalog that lost its /Pages is repointed at its one surviving page tree (DEBT-55). Not counted
  // here: the comment read-back counted it when the file opened.
  at('open');
  const { doc: pdfDoc } = await openPdfDoc(file, { repair: true, report: false });
  pdfDoc.registerFontkit(fontkit);
  const loadedFonts = {};
  const fontFailures = {};

  const fetchFont = async (fileName) => {
    if (loadedFonts[fileName]) return loadedFonts[fileName];
    const res = await withDeadline(fetch(`/fonts/${fileName}`), new SignFontFetchTimedOut({ limitMs: 20_000, font: fileName }), 'sign_export', 'deadline_font_fetch', {
      facts: () => ({ fonts_loaded: Object.keys(loadedFonts).length, online: navigator.onLine }),
    });
    if (!res.ok) throw new SignFontNotServed({ font: fileName, status: res.status });
    const customFont = await pdfDoc.embedFont(await res.arrayBuffer(), { subset: true });
    loadedFonts[fileName] = customFont;
    return customFont;
  };

  const loadCustomFont = async (fontFamily, fontWeight, fontStyle) => {
    const fileName = embeddedFontFile(fontFamily, fontWeight, fontStyle);
    if (!fileName) {
      console.warn(`Could not load unknown custom font ${fontFamily}`);
      return null;
    }
    try {
      return await fetchFont(fileName);
    } catch (error) {
      // A failed fetch is the network (offline, not yet provisioned), which is
      // expected. Classified by its message, read here and never sent; any other
      // TypeError, like WebKit's `undefined is not a function`, is ours.
      const network = error instanceof TypeError && /fetch|load failed|network/i.test(error.message);
      // A deadline is already reported by withDeadline, under its own step.
      if (!network && !(error instanceof SignFontFetchTimedOut)) {
        reportError('fonts', codeFailed('SignFetchFont', error, { asset: 'font', font: fileName, online: navigator.onLine }), 'fetch_custom_font');
      }
      // Kept for the export's own report: the refusal below says only which family.
      fontFailures[fontFamily] = { error, facts: await fontFailure(error, fileName) };
      console.warn(`Could not load custom font ${fileName}`, error);
      return null;
    }
  };

  // Font names go without their spaces, which a report's facts cannot hold.
  const refuseFont = (family) => {
    const refused = new FontUnavailableError(family);
    const failed = fontFailures[family];
    if (failed) refused.cause = failed.error;
    notePlace(refused, { font: family.replace(/\W+/g, '_'), ...(failed?.facts ?? { font_why: 'unknown_family' }) });
    return refused;
  };

  // Turn the pages before any geometry is read: pageGeometryFromPdfLibPage
  // reads /Rotate, so every element below, and land in the turned frame. Flattening draws in raw user space, so
  // it is unaffected by the turn.
  at('turn_pages');
  for (const [index, turns] of Object.entries(pageTurns)) {
    if (!(Number(index) in pdfDoc.getPages())) continue;
    const page = pdfDoc.getPage(Number(index));
    applyRotation(page, 90 * turns);
    // applyRotation can leave 360; /Rotate is kept in 0-270 so geometry reads stay canonical.
    const angle = page.getRotation().angle;
    if (angle >= 360) page.setRotation(degrees(angle % 360));
  }

  // The coverage pre-passes judge the elements as drawn, so the comment boxes resolve first;
  // drawElements resolves them again, which is a no-op on an already-resolved list.
  const elements = resolveCommentBoxes(sourceElements);

  // Load every exact face the document needs before coverage checking or page
  // mutation. The old generic Arimo fallback made an uncached Latin display
  // face look successful offline while exporting in a visibly different
  // font. A named refusal keeps the draft intact and points the UI back to the
  // font picker's explicit provisioning action instead.
  at('fonts');
  for (const element of elements) {
    if (element.type !== 'text' || !element.text) continue;
    const typography = resolveTypography(
      element.fontFamily,
      element.text,
      element.fontWeight,
      element.fontStyle,
      element.fontSize,
    );
    if (!await loadCustomFont(typography.family, typography.weight, typography.style)) {
      throw refuseFont(typography.family);
    }
  }

  // Refuse before writing anything, rather than embed a document some of
  // whose text silently has no glyphs (docs/hebrew-text-shaping-export.md,
  // "Layer 3"). Must run before the loop below touches pdfDoc at all - the
  // whole point is "refused" and "partially written" are never both true.
  at('coverage');
  const { characters: missingCharacters, pageNumbers } = await findUnrepresentableCharacters(elements, loadCustomFont);
  if (missingCharacters.length > 0) throw new UnrepresentableTextError(missingCharacters, pageNumbers);

  // Flatten before drawing any element, not after: the flattener appends each
  // annotation's appearance to its page (the same `page.pushOperators` this
  // file uses below for its own elements), so flattening first keeps PDkef's
  // own content on top of the flattened field rather than under it -
  // flattening after the draw loop would reproduce the "empty box on top of
  // the answer" defect (MOBI-02). It is inert on a document with no
  // annotations and never calls `getForm()`, which would strip XFA data.
  at('flatten');
  flattenDoc(pdfDoc);

  at('draw');
  await drawElements(pdfDoc, elements, { loadCustomFont, onProgress, onMark: (mark, page) => at('draw', { mark, page }) });

  at('save');

  return new Blob([await pdfDoc.save()], { type: 'application/pdf' });
}
