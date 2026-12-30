/** Sign's issue template, for the link of the form-field status line. Static prompts only. */
const TEMPLATE = `## What would you like to report or suggest?

Describe your bug, idea, or feedback about the Sign & Fill PDF tool.

## If something went wrong (optional)

- What were you trying to do?
- What happened, and what did you expect?
- How can we reproduce it?

## Helpful details (optional)

Browser and device, the feature involved (text, signatures, shapes, download, etc.), and language or font if relevant.

Please leave out private documents, signatures, and personal information. GitHub issues are public.
`;

/**
 * The prefilled GitHub issue behind "Send me the details", shown when the on-open form-field check did not finish. It
 * carries the one sanitised line naming what the check threw (FORM-11): `formDetectionDetail.ts` keeps an error's message
 * only for the errors the JS engine itself throws, so no label, filename or page text can reach this address. The body says
 * so too, because text appearing in a report somebody is about to publish should never be a surprise. English in every
 * locale: it is the language the repository's issues are written in.
 */
export function signFeedbackUrl(detectionFailure: string | null): string {
  const body = detectionFailure
    ? `${TEMPLATE}
## Added automatically

The form-field check did not finish on this device. This line is a technical
error name, added by the tool, with nothing from your document in it:

\`\`\`
${detectionFailure}
\`\`\`
`
    : TEMPLATE;
  return `https://github.com/shlomsh/pdkef/issues/new?${new URLSearchParams({ title: '[Sign & Fill PDF] Bug report or feedback', body })}`;
}
