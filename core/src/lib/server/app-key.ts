// The app singleton's global slot, with no import of app.ts (#3906): a module app.ts reaches (public-origin.ts, through
// checks/facts.ts) reads the app here without building one or closing an import cycle back to app.ts.
import type { EncoreApp } from './app';

// SvelteKit's prod bundle is a SEPARATE module graph from server.ts's, so a module-level `let _app` gives each its own
// instance (split-brain state). globalThis is what guarantees ONE across both.
export const APP_KEY = Symbol.for('encore.app');
export type GlobalWithApp = typeof globalThis & { [APP_KEY]?: EncoreApp };

/** The app if one is built, else undefined. Never builds it (that is `getApp`). */
export const peekApp = (): EncoreApp | undefined => (globalThis as GlobalWithApp)[APP_KEY];
