// PDK-37: what the client build gets for `@preact/signals` (astro.config.mjs noSignals). Only Astro's island
// renderer imports it, lazily, for a page that hands an island a signal, and no page here does.
export {};
