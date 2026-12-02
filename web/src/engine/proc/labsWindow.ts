/**
 * The lab worlds (labs/mascot-motion/world*.js) are classic scripts that hang their drawing functions on
 * `window.MM`. In the browser that is the real window. In Node (unit tests, esbuild bundles) there is none:
 * lend a stand-in for their first run only; labsWorlds.ts takes it back right after, so no test ever sees a
 * fake `window` (stageRuntime / audio code check `typeof window`).
 */
const g = globalThis as { window?: unknown };
export const LENT_WINDOW = typeof g.window === "undefined";
if (LENT_WINDOW) g.window = { MM: {} };
