/*
 * pdf-lib ships features no tool here calls, and every tool that writes a PDF downloaded them: the metrics of 13
 * standard fonts (stored already compressed, so brotli cannot shrink them again), an HTML parser and a colour
 * library for drawing SVG, and two copies of the HTML entity tables. The client build replaces each with the stub
 * below: half of pdf-lib.js (211 to 103 KB brotli). Client build only; dev and the unit tests keep the real modules.
 *
 * What stays: Helvetica, the one standard font used (page numbers, and pdf-lib's own form fields), and `encode`,
 * which has a real implementation. pdfLibTrim.test.mjs fails if src/ starts calling a feature removed here:
 * delete its stub then. The build fails if a pdf-lib upgrade moves a module, so no stub goes quietly unused.
 */
const FROM_PDF_LIB = /[\\/]node_modules[\\/]@cantoo[\\/]pdf-lib[\\/]/;
const UNUSED_FONT = /[\\/]standard-fonts[\\/](?!(?:Helvetica|all-encodings)\.)[\w-]+\.compressed\.json$/;
const FONT_FILES = 13;
const removed = (what) => `throw new Error('${what} is left out of this build (scripts/pdfLibTrim.mjs)');`;

export const STUBS = {
  'node-html-better-parser': `export const NodeType = { ELEMENT_NODE: 1, TEXT_NODE: 3, COMMENT_NODE: 8 };
    export const parse = () => { ${removed('SVG and XFA parsing')} };`,
  // pdf-lib builds its converter as the module loads, so only using it may throw.
  culori: `export const converter = () => () => { ${removed('CSS colour parsing')} };`,
  // html-entities' default mode: the five characters XML reserves.
  'html-entities': `const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
    export const encode = (text) => (text ? text.replace(/[<>&"']/g, (c) => ENTITIES[c]) : '');`,
};
const PREFIX = '\0pdf-lib-trim:';

export function pdfLibTrim() {
  const used = new Set();
  return {
    name: 'pdkef:pdf-lib-trim',
    apply: 'build',
    enforce: 'pre',
    applyToEnvironment: (environment) => environment.name === 'client',
    resolveId: (source, importer) => (Object.hasOwn(STUBS, source) && FROM_PDF_LIB.test(importer ?? '') ? PREFIX + source : null),
    load(id) {
      if (id.startsWith(PREFIX)) {
        const name = id.slice(PREFIX.length);
        used.add(name);
        return STUBS[name];
      }
      if (!FROM_PDF_LIB.test(id) || !UNUSED_FONT.test(id)) return null;
      used.add(id);
      return '""';
    },
    generateBundle() {
      const expected = Object.keys(STUBS).length + FONT_FILES;
      if (used.size !== expected) this.error(`pdfLibTrim replaced ${used.size} of ${expected} pdf-lib modules: an upgrade moved some. Update scripts/pdfLibTrim.mjs.`);
    },
  };
}
