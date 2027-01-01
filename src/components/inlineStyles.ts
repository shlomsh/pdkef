// Build-time only. The components that emit their CSS as
// `<style is:inline set:html>` (CompareFigure.astro, TheO.astro and others, so only the
// pages that render them carry it) and the CSP hash each page needs for it.
//
// Astro hashes only the styles it bundles itself, so these are registered by
// hand with `Astro.csp.insertStyleHash`. Since astro 7.3.3 (#17857, the render
// performance work) the page's CSP <meta> is written when its <head> is, before
// any component lower in the page has run, so a component can no longer hash
// its own style: the hash is registered by the route or layout that owns the
// <head>, from the text this module hands both sides. `npm run test:csp` names
// any page whose inline style has no hash.
import compareFigureCss from './compareFigure.css?inline';
import toolExamplesCss from './toolExamples.css?inline';
import theOCss from './theO.css?inline';
import comparisonCss from './comparison.css?inline';
import skyCss from './tool-page/sky.css?inline';
import toolQuestionsCss from './tool-page/toolQuestions.css?inline';
import redactStoryBase from './tool-page/redactStory.css?inline';
import quietFirstScreenCss from './tool-page/quietFirstScreen.css?inline';
import deviceFirstScreenCss from './tool-page/deviceFirstScreen.css?inline';
import { cspSha256 } from '../site-lib/cspHash.js';
import { theOTimelineCss } from '../site-lib/theOTimeline';
import { redactStoryCss } from '../site-lib/redactStoryTimeline';

/** What CompareFigure.astro emits: ?inline, so the build minifies it and the hash covers the shipped text. */
export const compareFigureStyle = compareFigureCss;

/** What ContentPage.astro emits for a comparison grid or its cards. */
export const comparisonStyle = comparisonCss;

/** What ToolExamplesCard.astro emits. */
export const toolExamplesStyle = toolExamplesCss;

/** What TheO.astro emits: the static rules plus the pacing-derived keyframes. */
export const theOStyle = theOCss + theOTimelineCss();

/** What ToolQuestions.astro emits, on every tool page. */
export const toolQuestionsStyle = skyCss + toolQuestionsCss;

/** What RedactStory.astro emits: the sky, the static rules and the scroll-timed ones. */
export const redactStoryStyle = skyCss + redactStoryBase + redactStoryCss();

/** What ToolStage.astro emits on a page with the quiet first screen. */
export const quietFirstScreenStyle = quietFirstScreenCss;

/** What DeviceFirstScreen.astro emits. */
export const deviceFirstScreenStyle = deviceFirstScreenCss;

// The slice of `Astro.csp` this needs; it is undefined without the CSP feature on.
type StyleHashSink = { insertStyleHash: (hash: `sha256-${string}`) => void } | undefined;

export function registerInlineStyle(csp: StyleHashSink, css: string): void {
  csp?.insertStyleHash(cspSha256(css));
}

/** A documentation page that renders a CompareFigure carries compareFigureStyle. */
export function registerContentPageStyles(
  csp: StyleHashSink,
  entry: { data: { sections: { blocks: { kind: string }[] }[] } },
): void {
  const hasFigure = entry.data.sections.some((section) => section.blocks.some((block) => block.kind === 'compareFigure'));
  if (hasFigure) registerInlineStyle(csp, compareFigureStyle);
  const hasComparison = entry.data.sections.some((section) => section.blocks.some((block) => block.kind === 'matrix' || block.kind === 'cards'));
  if (hasComparison) registerInlineStyle(csp, comparisonStyle);
}

/** A tool page with `examples` carries toolExamplesStyle, plus compareFigureStyle for a compare figure. */
export function registerToolPageStyles(
  csp: StyleHashSink,
  tool: { examples?: { figures: { kind: string }[] } },
): void {
  if (!tool.examples) return;
  registerInlineStyle(csp, toolExamplesStyle);
  if (tool.examples.figures.some((figure) => figure.kind === 'compare')) registerInlineStyle(csp, compareFigureStyle);
}
