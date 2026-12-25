import { PDFArray, PDFDict, PDFName, PDFNull, PDFPage, PDFPageLeaf, PDFRef, PDFStream, type PDFContext, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib';
import { isDestination, isGoTo, replaceRefsEverywhere } from './hiddenPages.ts';
import { CARRIED_FORM_KEYS, formDrawnNames, listedAnnotations, pruneUnshownFields, readFieldTree } from './formFields.ts';
import { NAMED_CATEGORIES, categoryDict, isPageNode, keepsName, ownContents, pageContentStreams, usedNames, type UsedNames } from './resourceNames.ts';

// PDK-176: copies the pages a tool keeps into the new document, for Redact, and
// since PDK-258 for Split, Edit Pages and Merge. pdf-lib's
// `copyPages` follows every reference out of a page, so a link, a bead or a
// form widget aimed at a page left out brought that page's original objects
// along, text and all, out of sight but in the file. Here one copy walks
// every kept page, and a reference to a page of the source becomes a
// reference to that page in the new document: a kept page's own copy, or a
// covered page's picture. A page left out with no picture is left behind, and a
// link to it leads nowhere. Its annotations, a covered page's annotations, and any page outside
// the source's page list, are left behind, and taken out of the array or
// dictionary that named them (a field's /Kids keeps its other widgets). A form
// field whose widgets were all left behind goes with them, value and all.
//
// PDK-178: a resource dictionary is copied with only the names the content
// that owns it draws (a page, a form, an appearance, a Type3 font), so a
// dictionary a kept page shares with a covered page, inherited from the page
// tree or the same one on both, leaves the covered page's pictures and forms
// behind. Each owner gets its own copy: two kept pages sharing one dictionary
// draw different names.
//
// PDK-180: the form comes along, holding only the fields a kept page shows a
// widget of (`formFields.ts`), with its defaults and the /DR fonts those
// fields name. A value-only fill (NeedAppearances, no appearance) draws only
// through the form, so without it every typed value on a kept page vanished.
// The XFA form and the calculation order stay behind: they name every page's fields.
// A button group with widgets on both kinds of page loses its pick (`forgetSplitPicks`).

const N = PDFName.of;
const LEFT_BEHIND = Symbol('leftBehind');
// A destination whose page was left behind, or a GoTo that lost its /D: it means nothing.
const GONE = Symbol('gone');

type Copied = PDFObject | typeof LEFT_BEHIND | typeof GONE;
/** Copies a source object into the new document; undefined when it is left behind. */
type Keep = (value: PDFObject) => PDFObject | undefined;

/** A new dictionary holding only the names `used` draws from `dict`. */
function copyUsedResources(src: PDFContext, dest: PDFContext, dict: PDFDict, used: UsedNames, keep: Keep): PDFDict {
  const out = PDFDict.withContext(dest);
  for (const [key, value] of dict.entries()) {
    const category = key.decodeText();
    const entries = (NAMED_CATEGORIES as readonly string[]).includes(category) ? categoryDict(src, dict, category) : undefined;
    if (!entries) {
      const next = keep(value);
      if (next) out.set(key, next);
      continue;
    }
    const kept = PDFDict.withContext(dest);
    for (const [name, entry] of entries.entries()) {
      const next = keepsName(used, category, name.decodeText()) ? keep(entry) : undefined;
      if (next) kept.set(name, next);
    }
    if (kept.keys().length > 0) out.set(key, kept);
  }
  return out;
}

/**
 * PDK-180: the source's form, holding only the fields a kept page shows a
 * widget of, with its defaults and the /DR names those fields draw. Runs once
 * every page is copied: a field no kept page reached was never copied.
 *
 * @param reached the new document's copy of a source field, if a kept page reached it
 * @param listed the annotations the kept pages list, as the new document's ref tags
 * @param setForm false to stop once the fields are pruned
 */
function carryForm(sourceDoc: PDFDocument, newDoc: PDFDocument, reached: (ref: PDFRef) => PDFRef | undefined, listed: ReadonlySet<string>, keep: Keep, setForm: boolean): void {
  const src = sourceDoc.context;
  const dest = newDoc.context;
  const sourceForm = src.lookup(sourceDoc.catalog.get(N('AcroForm')));
  if (!(sourceForm instanceof PDFDict)) return;
  const fields = src.lookup(sourceForm.get(N('Fields')));
  const copies = (fields instanceof PDFArray ? fields.asArray() : []).flatMap((item) => {
    const target = item instanceof PDFRef ? reached(item) : undefined;
    return target ? [target] : [];
  });
  const roots = pruneUnshownFields(dest, copies, listed);
  if (roots.length === 0 || !setForm) return;
  const form = PDFDict.withContext(dest);
  form.set(N('Fields'), dest.obj(roots));
  for (const key of CARRIED_FORM_KEYS) {
    const value = sourceForm.get(N(key));
    const next = value === undefined ? undefined : keep(value);
    if (next) form.set(N(key), next);
  }
  const resources = src.lookup(sourceForm.get(N('DR')));
  if (resources instanceof PDFDict) {
    const nodes = readFieldTree(dest, roots, listed).keys();
    form.set(N('DR'), copyUsedResources(src, dest, resources, formDrawnNames(dest, form, nodes), keep));
  }
  newDoc.catalog.set(N('AcroForm'), dest.register(form));
}

/** Whether a field or widget is a button, by its own /FT or the nearest field above it that has one. */
function isButton(context: PDFContext, field: PDFRef | PDFDict): boolean {
  const seen = new Set<PDFObject>();
  let at: PDFObject | undefined = field;
  while (at !== undefined && !seen.has(at)) {
    seen.add(at);
    const node: PDFObject | undefined = at instanceof PDFRef ? context.lookup(at) : at;
    if (!(node instanceof PDFDict)) return false;
    const type = node.get(N('FT'));
    if (type !== undefined) return type === N('Btn');
    at = node.get(N('Parent'));
  }
  return false;
}

/**
 * A button group's /Opt names its /Kids one by one, so a widget left behind takes its label with it.
 *
 * @returns the labels that stay, or null when none has to go
 */
function ownLabels(src: PDFContext, field: PDFDict, leftBehind: ReadonlySet<string>): PDFObject[] | null {
  const kids = src.lookup(field.get(N('Kids')));
  const labels = src.lookup(field.get(N('Opt')));
  if (!(kids instanceof PDFArray) || !(labels instanceof PDFArray) || labels.size() !== kids.size() || !isButton(src, field)) return null;
  const staying = labels.asArray().filter((_, i) => { const kid = kids.get(i); return !(kid instanceof PDFRef && leftBehind.has(kid.tag)); });
  return staying.length === labels.size() ? null : staying;
}

/**
 * Deletes the `made` objects nothing leads to from the kept pages or the form. A field left behind was copied entry by
 * entry before that was known, so its value could stay as an object of its own: unreachable, but saved.
 */
function dropOrphans(newDoc: PDFDocument, pages: PDFDict[], made: PDFRef[]): void {
  const context = newDoc.context;
  const form = newDoc.catalog.get(N('AcroForm'));
  const reached = new Set<string>();
  const stack: PDFObject[] = form === undefined ? [...pages] : [...pages, form];
  while (stack.length > 0) {
    const value = stack.pop()!;
    if (value instanceof PDFRef) {
      if (reached.has(value.tag)) continue;
      reached.add(value.tag);
      const target = context.lookup(value);
      if (target !== undefined) stack.push(target);
    } else if (value instanceof PDFStream) stack.push(value.dict);
    else if (value instanceof PDFDict) stack.push(...value.values());
    else if (value instanceof PDFArray) stack.push(...value.asArray());
  }
  for (const ref of made) if (!reached.has(ref.tag)) context.delete(ref);
}

/**
 * PDK-180: a button field (a radio group, or check boxes sharing one name)
 * holding a widget on a covered page and one on a kept page loses its pick.
 * Its value, its default, its kept widgets' states and its /Opt labels could
 * each say what was picked on the covered page, so all go to Off or away; a
 * pick made on the kept page goes too, and the person ticks it again. The
 * field is the one holding the widgets as its /Kids, never a container above
 * it, so check boxes that only share a container are left as they came.
 *
 * @param kept the source's kept pages; @param covered its covered or left out pages
 * @param keepShown leaves a field alone when a kept widget shows the pick: the page says it anyway
 */
function forgetSplitPicks(src: PDFContext, dest: PDFContext, kept: PDFDict[], covered: PDFDict[], copyOf: (ref: PDFRef) => PDFRef | undefined, keepShown: boolean): void {
  // Widgets that are kids of a field: no name of their own, a field as /Parent.
  const kidWidgets = (pages: PDFDict[]) => pages.flatMap((page) => {
    const annots = src.lookup(page.get(N('Annots')));
    return (annots instanceof PDFArray ? annots.asArray() : []).filter((item): item is PDFRef => {
      const widget = item instanceof PDFRef ? src.lookup(item) : undefined;
      return widget instanceof PDFDict && widget.get(N('Subtype')) === N('Widget') && !widget.has(N('T')) && widget.get(N('Parent')) instanceof PDFRef;
    });
  });
  const fieldOf = (widget: PDFRef) => src.lookup(widget, PDFDict).get(N('Parent')) as PDFRef;
  const keptWidgets = kidWidgets(kept);
  const keptTags = new Set(keptWidgets.map((widget) => widget.tag));
  const split = new Set(kidWidgets(covered).filter((widget) => !keptTags.has(widget.tag)).map((widget) => fieldOf(widget).tag));
  if (keepShown) {
    for (const widget of keptWidgets) {
      const state = src.lookup(widget, PDFDict).get(N('AS'));
      if (state !== undefined && state !== N('Off')) split.delete(fieldOf(widget).tag);
    }
  }
  for (const widget of keptWidgets) {
    if (!split.has(fieldOf(widget).tag) || !isButton(src, widget)) continue;
    for (const ref of [fieldOf(widget), widget]) {
      const target = copyOf(ref);
      const copy = target ? dest.lookup(target) : undefined;
      if (!(copy instanceof PDFDict)) continue;
      for (const key of ['V', 'DV', 'AS']) if (copy.has(N(key))) copy.set(N(key), N('Off'));
      copy.delete(N('Opt'));
    }
  }
}

interface CopyOptions {
  /** Redact: covered source page index to its picture page, already in the new document. Its form and resources are always cut to what the kept pages draw. */
  pictures?: Map<number, PDFPage>;
  /** False when other files share the new document (Merge): two forms can't both be its form. The fields still lose what no kept page shows. */
  form?: boolean;
}

/** Redact's copy: every page without a picture, each inserted at its own place. */
export function copyKeptPages(sourceDoc: PDFDocument, newDoc: PDFDocument, pictures: Map<number, PDFPage>): void {
  const indices = sourceDoc.getPageIndices().filter((i) => !pictures.has(i));
  copyPages(sourceDoc, newDoc, indices, { pictures }).forEach((page, i) => newDoc.insertPage(indices[i]!, page));
}

/**
 * Copies the source's pages at `indices` into the new document, in that order, with nothing of the pages left out.
 * Use it wherever pdf-lib's `copyPages` would write a file someone keeps.
 *
 * @returns the copies, for the caller to add to the page list
 */
export async function copyPagesInto(sourceDoc: PDFDocument, newDoc: PDFDocument, indices: readonly number[], options: Pick<CopyOptions, 'form'> = {}): Promise<PDFPage[]> {
  // As pdf-lib's own: a source built here (Merge's page for a photo) holds its picture back until it is flushed.
  await sourceDoc.flush();
  return copyPages(sourceDoc, newDoc, indices, options);
}

function copyPages(sourceDoc: PDFDocument, newDoc: PDFDocument, indices: readonly number[], { pictures, form = true }: CopyOptions = {}): PDFPage[] {
  const src = sourceDoc.context;
  const dest = newDoc.context;
  const sourcePages = sourceDoc.getPages();
  const keptIndices = new Set(indices);
  // With every page kept there is nothing to hide, so the resources go as they are and no content is read. Redact's always are cut: its check of the saved file expects it.
  const cutsResources = pictures !== undefined || sourcePages.some((_, i) => !keptIndices.has(i));

  /** Source ref tag to the new document's ref, set before anything is copied. */
  const copied = new Map<string, PDFRef>();
  const leftBehind = new Set<string>();
  /** New-document refs handed out while their object was being copied, then left behind: taken out once every page is copied. */
  const withdrawn = new Map<string, PDFRef | null>();
  /** Every object made by a copy, for `dropOrphans`. */
  const made: PDFRef[] = [];
  const kept: Array<{ page: PDFPage; ref: PDFRef }> = [];
  const annotTags = (page: PDFPage): string[] => {
    const list = src.lookup(page.node.get(N('Annots')));
    return list instanceof PDFArray ? list.asArray().filter((item) => item instanceof PDFRef).map((item) => (item as PDFRef).tag) : [];
  };
  // An annotation a kept page also lists stays: it shows there anyway.
  const onKeptPages = new Set(sourcePages.filter((_, i) => keptIndices.has(i)).flatMap(annotTags));
  sourcePages.forEach((page, i) => {
    if (keptIndices.has(i)) return;
    const picture = pictures?.get(i);
    if (picture) copied.set(page.ref.tag, picture.ref);
    else leftBehind.add(page.ref.tag);
    for (const tag of annotTags(page)) if (!onKeptPages.has(tag)) leftBehind.add(tag);
  });
  for (const index of indices) {
    const page = sourcePages[index]!;
    const ref = dest.nextRef();
    // A page asked for twice: links go to its first copy.
    if (!copied.has(page.ref.tag)) copied.set(page.ref.tag, ref);
    kept.push({ page, ref });
  }

  const copyRef = (ref: PDFRef): Copied => {
    if (leftBehind.has(ref.tag)) return LEFT_BEHIND;
    const known = copied.get(ref.tag);
    if (known) return known;
    const obj = src.lookup(ref);
    // A page or page tree node not in the page list: never copied.
    if (obj === undefined || isPageNode(obj)) return LEFT_BEHIND;
    const target = dest.nextRef();
    made.push(target);
    copied.set(ref.tag, target);
    const value = copy(obj);
    if (value === LEFT_BEHIND) {
      copied.delete(ref.tag);
      leftBehind.add(ref.tag);
      withdrawn.set(target.tag, null);
      return LEFT_BEHIND;
    }
    // Held by reference, it becomes the null object, so what holds it needs no change.
    dest.assign(target, value === GONE ? PDFNull : value);
    return target;
  };

  const size = (context: PDFContext, value: PDFObject | undefined): number => {
    const list = value === undefined ? undefined : context.lookup(value);
    return list instanceof PDFArray ? list.size() : 0;
  };

  /** `to` may start as a shallow clone of `from` (a stream's dict), so an entry left behind is deleted, not skipped. */
  const copyEntries = (from: PDFDict, to: PDFDict, contents?: PDFStream[]): void => {
    for (const [key, value] of from.entries()) {
      const next = cutsResources && key === N('Resources') && contents ? copyResources(value, contents) : copy(value);
      if (next === LEFT_BEHIND || next === GONE) to.delete(key);
      else to.set(key, next);
    }
  };

  /**
   * A new dictionary holding only what `contents` draws from `resources`.
   * Content that cannot be read keeps them all (the saved-file check flags that page).
   */
  const copyResources = (resources: PDFObject, contents: PDFStream[]): Copied => {
    const dict = src.lookup(resources);
    const used = dict instanceof PDFDict ? usedNames(src, contents, dict) : null;
    return dict instanceof PDFDict && used ? copyUsedResources(src, dest, dict, used, keep) : copy(resources);
  };

  /** A copy of `value`, or undefined when it is left behind or means nothing. */
  const keep = (value: PDFObject): PDFObject | undefined => {
    const next = copy(value);
    return next === LEFT_BEHIND || next === GONE ? undefined : next;
  };

  const copy = (value: PDFObject): Copied => {
    if (value instanceof PDFRef) return copyRef(value);
    if (value instanceof PDFStream) {
      const stream = value.clone(dest);
      copyEntries(value.dict, stream.dict, ownContents(src, value));
      return stream;
    }
    if (value instanceof PDFDict) {
      const dict = PDFDict.withContext(dest);
      copyEntries(value, dict, ownContents(src, value));
      // A form field (it has a name or a type) whose every widget or sub-field was left behind.
      const isField = value.has(N('T')) || value.has(N('FT'));
      if (isField && size(src, value.get(N('Kids'))) > 0 && size(dest, dict.get(N('Kids'))) === 0) return LEFT_BEHIND;
      const labels = isField ? ownLabels(src, value, leftBehind) : null;
      if (labels) dict.set(N('Opt'), dest.obj(labels.flatMap((label) => keep(label) ?? [])));
      return isGoTo(value) && value.has(N('D')) && !dict.has(N('D')) ? GONE : dict;
    }
    if (value instanceof PDFArray) {
      const array = PDFArray.withContext(dest);
      const destination = isDestination(value);
      for (const item of value.asArray()) {
        const next = copy(item);
        if (next === LEFT_BEHIND && destination && array.size() === 0) return GONE;
        // A name tree pairs names with values, so a value that means nothing stays as null.
        if (next === GONE) array.push(PDFNull);
        else if (next !== LEFT_BEHIND) array.push(next);
      }
      return array;
    }
    return value.clone();
  };

  const copies = kept.map(({ page, ref }) => {
    // As pdf-lib's copyPages: inherited entries move onto the page, and the
    // source's page tree stays behind.
    const node = PDFPageLeaf.fromMapWithContext(new Map(), dest);
    const source = page.node.clone();
    for (const name of PDFPageLeaf.InheritableEntries) {
      const key = N(name);
      const value = source.getInheritableAttribute(key);
      if (!source.has(key) && value !== undefined) source.set(key, value);
    }
    source.delete(N('Parent'));
    copyEntries(source, node, pageContentStreams(src, source));
    dest.assign(ref, node);
    return PDFPage.of(node, ref, newDoc);
  });
  const listed = listedAnnotations(dest, kept.map(({ ref }) => dest.lookup(ref, PDFDict)));
  carryForm(sourceDoc, newDoc, (ref) => copied.get(ref.tag), listed, keep, form);
  if (withdrawn.size > 0) replaceRefsEverywhere(newDoc, withdrawn);
  const coveredPages = sourcePages.filter((_, i) => !keptIndices.has(i)).map((page) => page.node);
  forgetSplitPicks(src, dest, kept.map(({ page }) => page.node), coveredPages, (ref) => copied.get(ref.tag), pictures === undefined);
  dropOrphans(newDoc, copies.map((page) => page.node), made);
  return copies;
}
