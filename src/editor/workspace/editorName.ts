/**
 * The word an error name starts with in the code the editors share: from the tool's id where the caller has it,
 * else from the page's own address.
 */
export function editorName(tool: string = globalThis.location?.pathname ?? ''): 'Sign' | 'Redact' | 'Highlight' | 'Editor' {
  if (tool.includes('redact')) return 'Redact';
  if (tool.includes('highlight')) return 'Highlight';
  return tool.includes('sign') ? 'Sign' : 'Editor';
}
