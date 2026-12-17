/**
 * The page-tree event's builders (DEBT-54, DEBT-55), apart from `maintenanceTelemetry.ts` because only a page that
 * opens a PDF with pdf-lib (`openPdfDoc.ts`) ever sends one: kept there, they rode in the bundle every page loads
 * and took `/open/` over its precache budget. The shapes still come from the one shared schema.
 */
import type { ToolId } from '../app/toolIds';
import type { MaintenanceEvent, PageTreeRoots, PageTreeShape } from './maintenanceEventSchema';

/**
 * A PDF's page list was rebuilt from its surviving page tree (DEBT-54). Only
 * one root can be adopted, so `roots` is always 'one'. The shape and the root
 * count are structure facts decided on the device, never document content; the
 * tool is the page it ran on, when it ran on a tool's page (DEBT-55).
 */
export function pdfPageTreeRepaired(shape: PageTreeShape, tool?: ToolId): MaintenanceEvent {
  return Object.freeze({
    name: 'pdf_page_tree',
    properties: Object.freeze({ outcome: 'repaired', shape, roots: 'one', ...(tool && { tool }) }),
  });
}

/** The page list could not be rebuilt: no root to adopt, or several to choose between. */
export function pdfPageTreeFailed(shape: PageTreeShape, roots: PageTreeRoots, tool?: ToolId): MaintenanceEvent {
  return Object.freeze({
    name: 'pdf_page_tree',
    properties: Object.freeze({ outcome: 'failed', shape, roots, ...(tool && { tool }) }),
  });
}
