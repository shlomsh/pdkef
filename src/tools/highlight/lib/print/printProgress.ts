/** How far a print job's sheets have got, for the report when they are not ready in time. */
export interface PrintProgress { stage: 'page_sizes' | 'draw' | 'load_images'; drawn: number; total: number; loaded: number }

export const newPrintProgress = (): PrintProgress => ({ stage: 'page_sizes', drawn: 0, total: 0, loaded: 0 });
