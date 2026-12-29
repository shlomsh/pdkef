// A one-page PDF with a word of its own in every place a page can keep one, and a search of a whole file for them.
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, PDFStream, PDFString, StandardFonts, decodePDFRawStream } from '@cantoo/pdf-lib';

/** What each place holds. A picture holds its word as pixel bytes. */
const WORDS = {
  text: 'SecretInText',
  'invisible text': 'SecretInvisible',
  'hidden layer': 'SecretInLayer',
  picture: 'SecretInPicture',
  comment: 'SecretInComment',
  field: 'SecretInField',
  'read-aloud text': 'SecretReadAloud',
  'page details': 'SecretInDetails',
};
export const EVERY_PLACE = Object.keys(WORDS);

export async function pageWithWordsEverywhere() {
  const doc = await PDFDocument.create();
  const { context, catalog } = doc;
  const page = doc.addPage([300, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const field = doc.getForm().createTextField('phone');
  field.setText(WORDS.field);
  field.addToPage(page, { x: 40, y: 100, width: 150, height: 20, font });

  const layer = context.register(context.obj({ Type: 'OCG', Name: PDFString.of('Notes') }));
  catalog.set(PDFName.of('OCProperties'), context.obj({ OCGs: [layer], D: { OFF: [layer] } }));
  // One grey pixel per letter: the word's own bytes are the picture.
  const picture = context.register(context.stream(WORDS.picture, { Type: 'XObject', Subtype: 'Image', Width: WORDS.picture.length, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
  const resources = page.node.Resources();
  resources.set(PDFName.of('Font'), context.obj({ F1: font.ref }));
  resources.set(PDFName.of('XObject'), context.obj({ Im1: picture }));
  resources.set(PDFName.of('Properties'), context.obj({ L1: layer }));
  page.node.set(PDFName.of('Contents'), context.register(context.stream([
    `/Span << /ActualText (${WORDS['read-aloud text']}) >> BDC BT /F1 14 Tf 40 240 Td (${WORDS.text}) Tj ET EMC`,
    `BT 3 Tr /F1 14 Tf 40 220 Td (${WORDS['invisible text']}) Tj ET`,
    `/OC /L1 BDC BT 0 Tr /F1 14 Tf 40 200 Td (${WORDS['hidden layer']}) Tj ET EMC`,
    'q 100 0 0 20 40 160 cm /Im1 Do Q',
  ].join('\n'))));
  const comment = context.register(context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [40, 240, 60, 260], Contents: PDFString.of(WORDS.comment) }));
  page.node.lookup(PDFName.of('Annots'), PDFArray).push(comment);
  page.node.set(PDFName.of('PieceInfo'), context.obj({ Editor: { Private: PDFHexString.fromText(WORDS['page details']) } }));
  return doc.save();
}

function* stringsIn(object) {
  if (object instanceof PDFString || object instanceof PDFHexString) yield object.decodeText();
  else if (object instanceof PDFArray) for (const item of object.asArray()) yield* stringsIn(item);
  else if (object instanceof PDFDict) for (const [, value] of object.entries()) yield* stringsIn(value);
  else if (object instanceof PDFStream) {
    yield* stringsIn(object.dict);
    let bytes = object.getContents();
    // A JPEG stays as it is: pdf-lib does not decode one.
    if (object instanceof PDFRawStream && String(object.dict.get(PDFName.of('Filter'))) !== '/DCTDecode') bytes = decodePDFRawStream(object).decode();
    const content = new TextDecoder('latin1').decode(bytes);
    yield content;
    // The words of a content stream may be written in hex, as pdf-lib writes a field's.
    for (const [, hex] of content.matchAll(/<([0-9a-fA-F]+)>/g)) yield PDFHexString.of(hex).decodeText();
  }
}

/** The places whose word is anywhere in the file: in any object, reachable or not, and in its raw bytes. */
export async function placesStillIn(bytes) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const all = [new TextDecoder('latin1').decode(bytes)];
  for (const [, object] of doc.context.enumerateIndirectObjects()) all.push(...stringsIn(object));
  return EVERY_PLACE.filter((place) => all.some((text) => text.includes(WORDS[place])));
}
