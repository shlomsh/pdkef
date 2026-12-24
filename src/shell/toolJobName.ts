/** The word a tool's error names start with: `SplitOpen`, `EditPagesDrawThumbnail`, `ToImageBuildForDrive`. */
const SHORT: Record<string, string> = { 'edit-pdf': 'EditPages', 'pdf-to-image': 'ToImage', 'scan-to-pdf': 'Scan', 'highlight-pdf': 'Highlight' };

export const toolJobName = (tool: string): string =>
  SHORT[tool] ?? tool.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
