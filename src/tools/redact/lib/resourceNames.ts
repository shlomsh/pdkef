/**
 * PDK-178: the resource names a piece of content draws, by category. A kept
 * page that shares its resource dictionary with a covered page (inherited
 * from the page tree, or the same dictionary on both) lists the covered
 * page's pictures and forms too; the export copies only the names the kept
 * page's content draws (`keptPages.ts`), and the saved-file check flags a
 * kept page that lists more (`check/savedStructure.ts`).
 *
 * A form XObject or a Type3 font with no resources of its own draws from the
 * resources of whatever draws it, so its names count there too.
 *
 * Pure over pdf-lib objects; nothing here changes a document.
 */
import { PDFArray, PDFDict, PDFName, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream, type PDFContext, type PDFObject } from '@cantoo/pdf-lib';
import { tokenize } from '#editor/adapters/pdf/contentStream.js';

/** Category name to the names drawn from it. */
type UsedNames = Map<string, Set<string>>;

/** The categories content looks names up in; any other resource entry (a /ProcSet) is never named. */
export const NAMED_CATEGORIES = ['XObject', 'Font', 'ExtGState', 'ColorSpace', 'Pattern', 'Shading', 'Properties'] as const;

/** Colour spaces a viewer applies by their name alone, never named in content. */
const IMPLICIT_COLOUR_SPACES = new Set(['DefaultGray', 'DefaultRGB', 'DefaultCMYK']);

/** Operator to the category its name operands are looked up in, and which name operand: the last, or (marked content) the second. */
const OPERATORS: Record<string, { category: string; second?: true }> = {
  Do: { category: 'XObject' },
  Tf: { category: 'Font' },
  gs: { category: 'ExtGState' },
  sh: { category: 'Shading' },
  cs: { category: 'ColorSpace' },
  CS: { category: 'ColorSpace' },
  scn: { category: 'Pattern' },
  SCN: { category: 'Pattern' },
  BDC: { category: 'Properties', second: true },
  DP: { category: 'Properties', second: true },
};

const N = PDFName.of;

type Token = ReturnType<typeof tokenize>[number];

const add = (used: UsedNames, category: string, name: string) => {
  let set = used.get(category);
  if (!set) used.set(category, (set = new Set()));
  set.add(name);
};

/** An inline image's dictionary may name a colour space resource (`/CS /Cs1`). */
function inlineImageColourSpace(bytes: Uint8Array, token: Token, used: UsedNames): void {
  // The dictionary runs from after `BI` to the first `ID` that stands alone.
  let end = token.start + 2;
  const isSpace = (b: number | undefined) => b === undefined || b === 0x20 || b === 0x0a || b === 0x0d || b === 0x09 || b === 0x0c || b === 0x00;
  while (end < token.end - 1 && !(bytes[end] === 0x49 && bytes[end + 1] === 0x44 && isSpace(bytes[end - 1]) && isSpace(bytes[end + 2]))) end += 1;
  const entries = tokenize(bytes.subarray(token.start + 2, end));
  entries.forEach((entry, i) => {
    const next = entries[i + 1];
    if (entry.type !== 'name' || (entry.value !== 'CS' && entry.value !== 'ColorSpace')) return;
    // A name, or an indexed space `[/I /Base hival lookup]` whose base may be a resource.
    const named = next?.type === 'name' ? [next] : next?.type === 'array' ? next.value.filter((item) => item.type === 'name') : [];
    for (const name of named) if (name.type === 'name') add(used, 'ColorSpace', name.value);
  });
}

/** The names one decoded content stream draws, added to `into`. @testSeam */
export function contentNames(bytes: Uint8Array, into: UsedNames = new Map()): UsedNames {
  let operands: Token[] = [];
  for (const token of tokenize(bytes)) {
    if (token.type === 'inlineimage') {
      inlineImageColourSpace(bytes, token, into);
      operands = [];
      continue;
    }
    if (token.type !== 'operator') {
      operands.push(token);
      continue;
    }
    const rule = OPERATORS[token.value];
    if (rule) {
      const names = operands.filter((operand) => operand.type === 'name');
      const name = rule.second ? (operands[1]?.type === 'name' ? operands[1] : undefined) : token.value === 'Tf' ? names[0] : names.at(-1);
      if (name?.type === 'name') add(into, rule.category, name.value);
    }
    operands = [];
  }
  return into;
}

/** A stream's decoded bytes, or null for a filter that cannot be undone here. */
function decodedStream(stream: PDFStream): Uint8Array | null {
  try {
    if (stream instanceof PDFRawStream) return decodePDFRawStream(stream).decode();
    const unencoded = (stream as PDFStream & { getUnencodedContents?: () => Uint8Array }).getUnencodedContents;
    return unencoded ? unencoded.call(stream) : stream.getContents();
  } catch {
    // expected: a filter pdf-lib cannot undo; the caller treats the stream as unreadable
    return null;
  }
}

const lookup = (context: PDFContext, value: PDFObject | undefined): PDFObject | undefined => (value === undefined ? undefined : context.lookup(value));

/** A category's dictionary in `resources`, if it is one. */
export function categoryDict(context: PDFContext, resources: PDFDict, category: string): PDFDict | undefined {
  const dict = lookup(context, resources.get(N(category)));
  return dict instanceof PDFDict ? dict : undefined;
}

/** A page or a page tree node: never part of another page's content. */
export const isPageNode = (obj: PDFObject | undefined): boolean => obj instanceof PDFDict && (obj.get(N('Type')) === N('Page') || obj.get(N('Type')) === N('Pages'));

/** A Type3 font's glyph streams, when it draws from the resources of what uses it. */
function inheritingGlyphs(context: PDFContext, font: PDFDict, seen: Set<PDFObject>): PDFStream[] {
  if (font.get(N('Subtype')) !== N('Type3')) return [];
  const procs = lookup(context, font.get(N('CharProcs')));
  if (!(procs instanceof PDFDict)) return [];
  const glyphs = procs.values().map((glyph) => lookup(context, glyph)).filter((glyph): glyph is PDFStream => glyph instanceof PDFStream && !seen.has(glyph));
  for (const glyph of glyphs) seen.add(glyph);
  return glyphs;
}

/**
 * The content streams under `root` that draw from the same resources as the
 * content that reached it: forms with no resources of their own, and the
 * glyphs of a Type3 font with none. Stops at anything that brings its own
 * resources (it draws from those) and at pages.
 */
function inheritingStreams(context: PDFContext, root: PDFObject, seen: Set<PDFObject>): PDFStream[] {
  const found: PDFStream[] = [];
  const stack: PDFObject[] = [root];
  while (stack.length > 0) {
    const value = stack.pop()!;
    const obj = value instanceof PDFRef ? context.lookup(value) : value;
    if (obj === undefined || seen.has(obj) || isPageNode(obj)) continue;
    seen.add(obj);
    if (obj instanceof PDFArray) stack.push(...obj.asArray());
    const dict = obj instanceof PDFStream ? obj.dict : obj;
    if (!(dict instanceof PDFDict) || dict.has(N('Resources'))) continue;
    // A form, or a tiling pattern (it should bring resources; some producers leave them out).
    if (obj instanceof PDFStream && (dict.get(N('Subtype')) === N('Form') || lookup(context, dict.get(N('PatternType')))?.toString() === '1')) found.push(obj);
    if (obj instanceof PDFDict) found.push(...inheritingGlyphs(context, obj, seen));
    for (const [key, entry] of dict.entries()) if (key !== N('Parent')) stack.push(entry);
  }
  return found;
}

const NEWLINE = Uint8Array.of(0x0a);

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

/**
 * Every name `contents` draws from `resources`, following what draws from the
 * same resources in turn. Null when a stream cannot be read: then nothing is
 * known to be unused.
 */
export function usedNames(context: PDFContext, contents: readonly PDFStream[], resources: PDFDict | undefined): UsedNames | null {
  const used: UsedNames = new Map();
  const seen = new Set<PDFObject>();
  const followed = new Set<string>();
  // One piece of content may be split over several streams at any token, so they are read as one.
  const joined: Uint8Array[] = [];
  for (const stream of contents) {
    seen.add(stream);
    const bytes = decodedStream(stream);
    if (bytes === null) return null;
    joined.push(bytes, NEWLINE);
  }
  const queue: Array<Uint8Array | PDFStream> = [concat(joined)];
  while (queue.length > 0) {
    const next = queue.shift()!;
    const bytes = next instanceof Uint8Array ? next : decodedStream(next);
    if (bytes === null) return null;
    contentNames(bytes, used);
    if (!resources) continue;
    for (const [category, names] of used) {
      const dict = categoryDict(context, resources, category);
      if (!dict) continue;
      for (const name of names) {
        const key = `${category}/${name}`;
        if (followed.has(key)) continue;
        followed.add(key);
        const entry = dict.get(N(name));
        if (entry !== undefined) queue.push(...inheritingStreams(context, entry, seen));
      }
    }
  }
  return used;
}

/** Whether a resource entry stays: content draws it, or a viewer applies it by its name alone. */
export const keepsName = (used: UsedNames, category: string, name: string): boolean =>
  (category === 'ColorSpace' && IMPLICIT_COLOUR_SPACES.has(name)) || (used.get(category)?.has(name) ?? false);

/** `Category/Name` for each entry in `resources` that nothing in `used` draws, sorted. */
export function undrawnNames(context: PDFContext, resources: PDFDict, used: UsedNames): string[] {
  const out: string[] = [];
  for (const category of NAMED_CATEGORIES) {
    const dict = categoryDict(context, resources, category);
    if (!dict) continue;
    for (const key of dict.keys()) {
      const name = key.decodeText();
      if (!keepsName(used, category, name)) out.push(`${category}/${name}`);
    }
  }
  return out.sort();
}

/** The streams a /Contents or /CharProcs value holds, or an appearance's (a stream, or a dictionary of states). */
function streamsIn(context: PDFContext, value: PDFObject | undefined): PDFStream[] {
  const resolved = lookup(context, value);
  if (resolved instanceof PDFStream) return [resolved];
  if (resolved instanceof PDFArray) return resolved.asArray().flatMap((item) => streamsIn(context, item));
  if (resolved instanceof PDFDict) return resolved.values().flatMap((item) => streamsIn(context, item));
  return [];
}

/** What draws from a page's resources: its content, and its annotations' appearances that bring none of their own. */
export function pageContentStreams(context: PDFContext, page: PDFDict): PDFStream[] {
  const annots = lookup(context, page.get(N('Annots')));
  const appearances = (annots instanceof PDFArray ? annots.asArray() : [])
    .map((annot) => lookup(context, annot))
    .flatMap((annot) => (annot instanceof PDFDict ? streamsIn(context, annot.get(N('AP'))) : []))
    .filter((stream) => !stream.dict.has(N('Resources')));
  return [...streamsIn(context, page.get(N('Contents'))), ...appearances];
}

/** What draws from an object's own /Resources: a stream's content, or a Type3 font's glyphs. Undefined when it has none. */
export function ownContents(context: PDFContext, value: PDFStream | PDFDict): PDFStream[] | undefined {
  if (value instanceof PDFStream) return value.dict.has(N('Resources')) ? [value] : undefined;
  if (value.has(N('Resources')) && value.get(N('Subtype')) === N('Type3')) return streamsIn(context, value.get(N('CharProcs')));
  return undefined;
}
