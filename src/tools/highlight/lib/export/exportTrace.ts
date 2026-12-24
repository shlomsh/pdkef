/** Where the export has got to, for a failure's report: kept apart so naming it loads no pdf-lib. */
export interface ExportTrace {
  stage: 'load_code' | 'open' | 'turn' | 'draw' | 'save';
  /** The mark being drawn: its kind, its page (from 1) and how far the drawing is. */
  kind?: string;
  page?: number;
  progress_pct?: number;
}
