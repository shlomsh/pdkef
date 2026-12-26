/**
 * Loads the generated glyph table into fontCoverageLookup.js. Import this for
 * its side effect wherever text is checked against a font. It lives with Sign,
 * the one tool that does; vitest.config.js loads it for every unit test.
 */
import * as table from '#editor/text/fontCoverageTable.js';
import { registerFontCoverage } from '#editor/text/fontCoverageLookup.js';

registerFontCoverage(table);
